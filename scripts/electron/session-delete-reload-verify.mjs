// Focused regression check: a session deleted from the sidebar must stay deleted
// after the renderer reloads. Does not need a model/provider fixture.
import { _electron as electron } from "playwright";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

delete process.env.ELECTRON_RUN_AS_NODE;
delete process.env.NODE_OPTIONS;

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const userData = mkdtempSync(join(tmpdir(), "ninide-delete-verify-"));
const piAgentDir = join(userData, "pi-agent");
const { mkdirSync } = await import("node:fs");
mkdirSync(piAgentDir, { recursive: true });
writeFileSync(join(piAgentDir, "models.json"), JSON.stringify({ providers: {} }));
writeFileSync(join(piAgentDir, "auth.json"), "{}");

const consoleErrors = [];
let app;
try {
  app = await electron.launch({
    args: [`--user-data-dir=${userData}`, ROOT],
    executablePath: join(ROOT, "node_modules", ".bin", "electron"),
    cwd: ROOT,
    timeout: 90_000,
    env: {
      ...process.env,
      ELECTRON_RENDERER_URL: "",
      PI_CODING_AGENT_DIR: piAgentDir,
      NINIDE_DEBUG_UI: "0",
      NINIDE_HARNESS_FILE: "",
    },
  });
  const page = await app.firstWindow();
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  await page.waitForFunction(() => Boolean(window.api), null, { timeout: 30_000 });

  const invoke = (channel, payload) => page.evaluate(
    ({ name, data }) => window.api.invoke(name, data),
    { name: channel, data: payload },
  );

  await invoke("agent:init", userData);
  const created = await invoke("agent:new-session", { cwd: userData });
  if (!created?.sessionId) throw new Error(`session creation failed: ${JSON.stringify(created)}`);
  const sessionId = created.sessionId;

  const listSessions = () => invoke("sessions:list", userData);
  const before = await listSessions();
  if (!before.some((session) => session.sessionId === sessionId)) {
    throw new Error(`created session missing from list: ${JSON.stringify(before)}`);
  }

  const filesWithSession = () => {
    const found = [];
    const visit = (dir) => {
      let entries;
      try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const entry of entries) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) visit(path);
        else if (entry.name.endsWith(".jsonl") && readFileSync(path, "utf8").includes(sessionId)) found.push(path);
      }
    };
    // Only session JSONL files live here; ninide-events.jsonl is the event log and
    // legitimately keeps historical ids after a deletion.
    visit(join(piAgentDir, "sessions"));
    return found;
  };
  if (filesWithSession().length === 0) throw new Error(`session file not found for ${sessionId}`);

  const result = await invoke("sessions:delete", { sessionId, cwd: userData });
  if (result?.ok !== true) throw new Error(`session delete failed: ${JSON.stringify(result)}`);

  const afterDelete = await listSessions();
  if (afterDelete.some((session) => session.sessionId === sessionId)) {
    throw new Error(`deleted session still listed before reload: ${JSON.stringify(afterDelete)}`);
  }
  const filesAfterDelete = filesWithSession();
  if (filesAfterDelete.length > 0) {
    throw new Error(`deleted session file still on disk: ${filesAfterDelete.join(", ")}`);
  }

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#root").waitFor({ state: "attached", timeout: 20_000 });
  await page.waitForFunction(() => Boolean(window.api), null, { timeout: 30_000 });
  await page.waitForTimeout(1_500);

  const afterReload = await listSessions();
  if (afterReload.some((session) => session.sessionId === sessionId)) {
    throw new Error(`deleted session reappeared after reload: ${JSON.stringify(afterReload)}`);
  }
  const filesAfterReload = filesWithSession();
  if (filesAfterReload.length > 0) {
    throw new Error(`deleted session file reappeared after reload: ${filesAfterReload.join(", ")}`);
  }

  const cspErrors = consoleErrors.filter((error) => /Content Security Policy|Refused to connect/i.test(error));
  if (cspErrors.length > 0) throw new Error(`CSP violations: ${cspErrors.slice(0, 3).join(" | ")}`);

  console.log("PASS session stays deleted across renderer reload");
  process.exitCode = 0;
} catch (error) {
  console.error(`FAIL ${error?.message ?? error}`);
  if (consoleErrors.length > 0) console.error(`console errors: ${consoleErrors.slice(0, 5).join(" | ")}`);
  process.exitCode = 1;
} finally {
  await app?.close().catch(() => {});
  rmSync(userData, { recursive: true, force: true });
}

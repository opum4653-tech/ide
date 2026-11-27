import { _electron } from "playwright";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(".");
const userData = mkdtempSync(join(tmpdir(), "ninide-ti-"));
const piAgentDir = join(userData, "pi-agent");
mkdirSync(piAgentDir, { recursive: true });
writeFileSync(join(piAgentDir, "models.json"), JSON.stringify({ providers: {} }) + "\n");
writeFileSync(join(piAgentDir, "auth.json"), "{}\n");

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.NODE_OPTIONS;
Object.assign(env, { ELECTRON_RENDERER_URL: "", PI_CODING_AGENT_DIR: piAgentDir });

const app = await _electron.launch({
  args: [`--user-data-dir=${userData}`, ROOT, "--disable-gpu"],
  executablePath: join(ROOT, "node_modules/.bin/electron"),
  cwd: ROOT, timeout: 60_000, env,
});
try {
  const page = await app.firstWindow();
  await page.waitForTimeout(3000);
  const r = await page.evaluate(async () => {
    const api = window.api;
    if (!api?.invoke) return { error: "no window.api.invoke" };
    const t0 = performance.now();
    try {
      const res = await Promise.race([
        api.invoke("tasks_list"),
        new Promise((_, rej) => setTimeout(() => rej(new Error("TIMEOUT after 8s")), 8000)),
      ]);
      return { ok: true, ms: Math.round(performance.now() - t0), res };
    } catch (e) {
      return { ok: false, ms: Math.round(performance.now() - t0), err: String(e?.message ?? e) };
    }
  });
  console.log("tasks_list =>", JSON.stringify(r, null, 2));
} finally {
  await app.close().catch(() => {});
}

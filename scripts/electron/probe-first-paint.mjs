#!/usr/bin/env node
import { _electron } from "playwright";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const OUT_DIR = join(ROOT, "artifacts/first-paint");

mkdirSync(OUT_DIR, { recursive: true });
const userData = mkdtempSync(join(tmpdir(), "ninide-first-paint-"));
const piAgentDir = join(userData, "pi-agent");
const workspace = join(userData, "workspace");
mkdirSync(piAgentDir, { recursive: true });
mkdirSync(workspace, { recursive: true });
writeFileSync(join(piAgentDir, "models.json"), JSON.stringify({ providers: {} }, null, 2) + "\n", { mode: 0o600 });
writeFileSync(join(piAgentDir, "auth.json"), JSON.stringify({}, null, 2) + "\n", { mode: 0o600 });

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.NODE_OPTIONS;
Object.assign(env, {
  ELECTRON_RENDERER_URL: "",
  PI_CODING_AGENT_DIR: piAgentDir,
  NINIDE_DEBUG_UI: "0",
  NINIDE_HARNESS_FILE: "",
});

const app = await _electron.launch({
  args: [`--user-data-dir=${userData}`, ROOT, "--disable-gpu"],
  executablePath: process.env.NINIDE_ELECTRON_PATH ?? join(ROOT, "node_modules/.bin/electron"),
  cwd: ROOT,
  timeout: 60_000,
  env,
});

const errors = [];
try {
  const page = await app.firstWindow();
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text().slice(0, 240)}`);
  });

  await app.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.setContentSize(1440, 900);
  }).catch(() => {});

  // Fast sequence of captures right after DOM ready.
  await page.waitForLoadState("domcontentloaded", { timeout: 30_000 });
  for (let i = 0; i < 8; i += 1) {
    await page.screenshot({ path: join(OUT_DIR, `f${i}.png`) }).catch(() => {});
    await page.waitForTimeout(120);
  }
  await page.waitForTimeout(2500);
  await page.screenshot({ path: join(OUT_DIR, "settled.png") });

  const metrics = await page.evaluate(() => {
    const q = (s) => document.querySelector(s);
    const rect = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x), y: Math.round(r.y) };
    };
    return {
      body: rect(document.body),
      app: rect(q(".app")),
      appBody: rect(q(".app__body")),
      sidebar: rect(q(".app__sidebar-shell")),
      main: rect(q(".app__main")),
      workspaceContent: rect(q(".app__workspace-content")),
      workspacePanel: rect(q(".app__workspace-panel")),
      rightSidebar: rect(q(".app-right-sidebar")),
      titlebar: rect(q(".titlebar")),
      scroll: {
        docH: document.documentElement.scrollHeight,
        winH: window.innerHeight,
        bodyOverflowY: getComputedStyle(document.body).overflowY,
        appOverflow: q(".app") ? getComputedStyle(q(".app")).overflow : null,
      },
    };
  });
  console.log(JSON.stringify({ metrics, errors }, null, 2));
} finally {
  await app.close().catch(() => {});
}

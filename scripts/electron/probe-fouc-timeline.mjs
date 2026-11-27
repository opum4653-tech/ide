#!/usr/bin/env node
import { _electron } from "playwright";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const OUT_DIR = join(ROOT, "artifacts/first-paint");
mkdirSync(OUT_DIR, { recursive: true });

const userData = mkdtempSync(join(tmpdir(), "ninide-fouc-"));
const piAgentDir = join(userData, "pi-agent");
mkdirSync(piAgentDir, { recursive: true });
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

try {
  const page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1440, 900)).catch(() => {});

  // Poll as fast as possible for the first paint state of #root.
  const timeline = await page.evaluate(async () => {
    const samples = [];
    const t0 = performance.now();
    const snap = (label) => {
      const root = document.getElementById("root");
      const splash = document.getElementById("splash-loader");
      const cs = document.body ? getComputedStyle(document.body) : null;
      samples.push({
        t: Math.round(performance.now() - t0),
        label,
        rootChildren: root ? root.children.length : -1,
        hasSplash: Boolean(splash),
        rootFirstClass: root?.firstElementChild?.className ?? null,
        bodyBg: cs?.backgroundColor ?? null,
        appPresent: Boolean(document.querySelector(".app")),
        skeletons: document.querySelectorAll(".react-loading-skeleton").length,
      });
    };
    snap("start");
    for (let i = 0; i < 120; i += 1) {
      await new Promise((r) => requestAnimationFrame(r));
      if (i % 10 === 0) snap(`raf${i}`);
    }
    snap("end");
    return samples;
  });
  console.log(JSON.stringify(timeline, null, 2));
} finally {
  await app.close().catch(() => {});
}

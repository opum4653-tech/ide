#!/usr/bin/env node
import { _electron } from "playwright";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const OUT_DIR = join(ROOT, "artifacts/first-paint");
mkdirSync(OUT_DIR, { recursive: true });

const userData = mkdtempSync(join(tmpdir(), "ninide-fouc2-"));
const piAgentDir = join(userData, "pi-agent");
mkdirSync(piAgentDir, { recursive: true });
writeFileSync(join(piAgentDir, "models.json"), JSON.stringify({ providers: {} }, null, 2) + "\n", { mode: 0o600 });
writeFileSync(join(piAgentDir, "auth.json"), JSON.stringify({}, null, 2) + "\n", { mode: 0o600 });

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.NODE_OPTIONS;
Object.assign(env, { ELECTRON_RENDERER_URL: "", PI_CODING_AGENT_DIR: piAgentDir, NINIDE_DEBUG_UI: "0", NINIDE_HARNESS_FILE: "" });

const app = await _electron.launch({
  args: [`--user-data-dir=${userData}`, ROOT, "--disable-gpu"],
  executablePath: process.env.NINIDE_ELECTRON_PATH ?? join(ROOT, "node_modules/.bin/electron"),
  cwd: ROOT, timeout: 60_000, env,
});

try {
  const page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1440, 900)).catch(() => {});

  const report = await page.evaluate(async () => {
    const out = { snapshots: [] };
    const t0 = performance.now();
    for (let i = 0; i < 60; i += 1) {
      await new Promise((r) => requestAnimationFrame(r));
      const t = Math.round(performance.now() - t0);
      const sk = [...document.querySelectorAll(".react-loading-skeleton")];
      const key = sk.map((e) => {
        const r = e.getBoundingClientRect();
        return `${e.className.replace(/react-loading-skeleton/g, "").trim() || "sk"}[${Math.round(r.width)}x${Math.round(r.height)}@${Math.round(r.x)},${Math.round(r.y)}]`;
      }).join(" ");
      const prev = out.snapshots[out.snapshots.length - 1];
      if (!prev || prev.skeletons !== key) {
        out.snapshots.push({
          t, skeletons: key,
          appHtmlLen: document.querySelector(".app")?.outerHTML.length ?? 0,
          hasSidebar: Boolean(document.querySelector(".app__sidebar-shell")),
          hasToolbar: Boolean(document.querySelector(".app__main-toolbar, .main-toolbar, .titlebar")),
          textLen: (document.body.innerText || "").trim().length,
        });
      }
    }
    return out;
  });
  console.log(JSON.stringify(report, null, 2));
} finally {
  await app.close().catch(() => {});
}

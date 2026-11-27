#!/usr/bin/env node
import { _electron } from "playwright";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const OUT_DIR = join(ROOT, "artifacts/first-paint");
mkdirSync(OUT_DIR, { recursive: true });

const userData = mkdtempSync(join(tmpdir(), "ninide-shellsk-"));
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

  // Poll from the very first frame and grab the shell skeleton as soon as it appears.
  // Suppress the onboarding tour so the shell skeleton is not hidden behind its blurred backdrop.
  await page.addInitScript(() => {
    try {
      window.localStorage.setItem("ninide.onboarding.state", JSON.stringify({ status: "done" }));
      window.localStorage.setItem("ninide.tour.state", "seen");
    } catch {}
  });

  const captured = await page.evaluate(async () => {
    const shots = [];
    for (let i = 0; i < 400; i += 1) {
      const shell = document.querySelector(".workbench-skeleton");
      if (shell) {
        const sk = [...document.querySelectorAll(".react-loading-skeleton")];
        const anim = getComputedStyle(sk[0] ?? document.body, "::after");
        shots.push({
          total: sk.length,
          sized: sk.filter((e) => {
            const r = e.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          }).length,
          animationName: anim.animationName,
          animationDuration: anim.animationDuration,
          pseudoDisplay: anim.display,
          background: getComputedStyle(sk[0] ?? document.body).backgroundColor,
        });
        return shots;
      }
      await new Promise((r) => requestAnimationFrame(r));
    }
    return shots;
  });
  console.log(JSON.stringify(captured, null, 2));

  await page.screenshot({ path: join(OUT_DIR, "shell-skeleton.png") }).catch(() => {});
  console.log("captured shell-skeleton.png");

  const metrics = await page.evaluate(() => {
    const sk = [...document.querySelectorAll(".react-loading-skeleton")];
    const sized = sk.filter((e) => e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().height > 0);
    const anim = getComputedStyle(document.querySelector(".react-loading-skeleton") ?? document.body, "::after");
    return {
      total: sk.length,
      sized: sized.length,
      zeroSized: sk.length - sized.length,
      animationName: anim.animationName,
      animationDuration: anim.animationDuration,
      pseudoDisplay: anim.display,
      background: getComputedStyle(document.querySelector(".react-loading-skeleton") ?? document.body).backgroundColor,
    };
  });
  console.log(JSON.stringify(metrics, null, 2));

  await page.waitForTimeout(3000);
  await page.screenshot({ path: join(OUT_DIR, "after-settled.png") }).catch(() => {});
  console.log("captured after-settled.png");
} finally {
  await app.close().catch(() => {});
}

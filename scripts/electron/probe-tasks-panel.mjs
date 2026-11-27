#!/usr/bin/env node
/**
 * Regression probe for the bottom "运行中任务 (0)" hidden card.
 *
 * Phase 1 (live): the app must NOT paint a tasks panel at all when the task list
 *                 is empty — neither on first load nor after a renderer reload.
 * Phase 2 (static): renders the real built CSS plus a mirror of the slow-path
 *                   loading row, so the shape/geometry can be checked
 *                   deterministically instead of trying to catch a ~1 ms flash.
 */
import { _electron } from "playwright";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const PANEL_SOURCE = join(ROOT, "src/ninide/workbench/ui/ninide-ui-automation/src/TasksPanel.tsx");
const ASSETS = join(ROOT, "dist/renderer/assets");

let exitCode = 0;
const fail = (message) => { console.error("FAIL:", message); exitCode = 1; };

// --- Source-level guards ----------------------------------------------------------
const source = readFileSync(PANEL_SOURCE, "utf8");
if (source.includes("tasks-panel__loading")) fail("legacy full-width loading row is still rendered");
if (/<Skeleton\s+count=\{3\}/.test(source)) fail("three-bar bare skeleton is still rendered");

if (!existsSync(ASSETS)) {
  console.error("dist/renderer/assets missing — run `npx electron-vite build` first.");
  process.exit(1);
}
const css = readdirSync(ASSETS).filter((f) => f.endsWith(".css"))
  .map((f) => readFileSync(join(ASSETS, f), "utf8")).join("\n");
if (!css.includes("@keyframes react-loading-skeleton")) fail("official skeleton stylesheet was dropped by the build");

// --- Static mirror of the loading row --------------------------------------------
const sk = (cls, w, h, radius, circle) =>
  `<span class="react-loading-skeleton${circle ? " react-loading-skeleton--circle" : ""} ${cls}" style="width:${w}px;height:${h}px;border-radius:${circle ? "50%" : `${radius}px`}"></span>`;
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;padding:24px;background:#fff}
${css}
</style></head><body>
<div class="tasks-panel" style="width:360px">
  <div class="tasks-panel__header"><h3 class="tasks-panel__title">运行中任务 (0)</h3></div>
  <ul class="tasks-panel__list" id="list">
    <li class="tasks-panel__item tasks-panel__skeleton-item" role="status" aria-busy="true">
      ${sk("tasks-panel__skeleton-icon", 26, 26, 0, true)}
      <div class="tasks-panel__item-body">
        ${sk("", 208, 14, 4)}
        ${sk("", 128, 11, 4)}
      </div>
      ${sk("tasks-panel__skeleton-action", 36, 26, 8)}
    </li>
  </ul>
</div>
</body></html>`;
const staticDir = mkdtempSync(join(tmpdir(), "ninide-tasks-static-"));
writeFileSync(join(staticDir, "index.html"), html, "utf8");

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.NODE_OPTIONS;

const userData = mkdtempSync(join(tmpdir(), "ninide-tasks-live-"));
const piAgentDir = join(userData, "pi-agent");
mkdirSync(piAgentDir, { recursive: true });
writeFileSync(join(piAgentDir, "models.json"), JSON.stringify({ providers: {} }) + "\n");
writeFileSync(join(piAgentDir, "auth.json"), "{}\n");
Object.assign(env, { ELECTRON_RENDERER_URL: "", PI_CODING_AGENT_DIR: piAgentDir });

const app = await _electron.launch({
  args: [`--user-data-dir=${userData}`, ROOT, "--disable-gpu"],
  executablePath: process.env.NINIDE_ELECTRON_PATH ?? join(ROOT, "node_modules/.bin/electron"),
  cwd: ROOT, timeout: 60_000, env,
});

try {
  const page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1440, 900)).catch(() => {});
  await page.waitForTimeout(4000);

  const livePanel = async (label) => {
    const r = await page.evaluate(() => {
      const panel = document.querySelector(".tasks-panel");
      return panel ? { present: true, text: panel.textContent?.trim().slice(0, 80) } : { present: false };
    });
    console.log(`live ${label}:`, JSON.stringify(r));
    if (r.present) fail(`empty task list still painted a tasks panel ${label}`);
  };
  await livePanel("after first load");
  await page.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
  await page.waitForTimeout(4000);
  await livePanel("after reload");

  // Static geometry check on the same Electron renderer, using the built CSS.
  await page.goto(`file://${join(staticDir, "index.html").replace(/\\/g, "/")}`);
  await page.waitForSelector(".react-loading-skeleton", { timeout: 15_000 });
  const report = await page.evaluate(() => {
    const list = document.querySelector("#list");
    const boxes = [...document.querySelectorAll(".react-loading-skeleton")].map((el) => {
      const r = el.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), cls: el.className };
    });
    const first = boxes.length ? document.querySelector(".react-loading-skeleton") : null;
    const after = first ? getComputedStyle(first, "::after") : null;
    return {
      listStyle: list ? getComputedStyle(list).listStyleType : null,
      paddingLeft: list ? getComputedStyle(list).paddingLeft : null,
      boxes,
      animation: after?.animationName ?? null,
      shimmer: after?.display === "block" && (after?.backgroundImage ?? "").includes("linear-gradient"),
    };
  });
  console.log("\n── slow-path loading row (built CSS) ──");
  console.log(JSON.stringify(report, null, 2));

  if (report.listStyle !== "none") fail("list bullets are still visible");
  if (report.paddingLeft !== "0px") fail("list keeps the default inset");
  if (report.boxes.length !== 4) fail("loading row does not have the 4 shape-matched skeleton boxes");
  const expected = [[26, 26], [208, 14], [128, 11], [36, 26]];
  report.boxes.forEach((b, i) => {
    if (b.w !== expected[i][0] || b.h !== expected[i][1]) {
      fail(`skeleton box ${i} is ${b.w}x${b.h}, expected ${expected[i][0]}x${expected[i][1]}`);
    }
  });
  if (report.animation !== "react-loading-skeleton" || !report.shimmer) {
    fail("official skeleton shimmer is missing");
  }

  console.log(exitCode === 0
    ? "\nRESULT: PASS — hidden tasks card gone; slow-path skeleton is shape-matched and official"
    : "\nRESULT: FAIL");
} catch (err) {
  console.error("probe error:", err.message);
  exitCode = 1;
} finally {
  await app.close().catch(() => {});
}
process.exit(exitCode);

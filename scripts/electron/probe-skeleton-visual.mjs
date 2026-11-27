#!/usr/bin/env node
/**
 * Deterministic visual + geometry check for the workbench shell skeleton.
 *
 * The transient skeleton window is ~200-600ms, which makes "catch it live" screenshots
 * flaky. Instead this probe renders the *real* built CSS plus a mirror of the
 * `WorkbenchSkeleton` markup in a standalone Electron window, so the capture is stable
 * and repeatable — usable as a visual regression fixture.
 *
 * What it verifies:
 *   1. Every skeleton box has real geometry (no collapsed 0x0 / 0x11 blocks).
 *   2. The library's shimmer animation is actually applied
 *      (`animationName === "react-loading-skeleton"`).
 *   3. The skeleton background resolves to the themed token, not transparent.
 */
import { _electron } from "playwright";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const OUT_DIR = join(ROOT, "artifacts/first-paint");
mkdirSync(OUT_DIR, { recursive: true });

// --- Locate the built stylesheets -------------------------------------------------
const assetsDir = join(ROOT, "dist/renderer/assets");
if (!existsSync(assetsDir)) {
  console.error("dist/renderer/assets missing — run `npx electron-vite build` first.");
  process.exit(1);
}
const cssFiles = readdirSync(assetsDir).filter((f) => f.endsWith(".css"));
const css = cssFiles.map((f) => readFileSync(join(assetsDir, f), "utf8")).join("\n");

if (!css.includes("@keyframes react-loading-skeleton")) {
  console.error("FAIL: `@keyframes react-loading-skeleton` not found in the built CSS — library stylesheet was dropped.");
  process.exit(1);
}

// --- Mirror of src/features/app/WorkbenchSkeleton.tsx ------------------------------
const NAV_LABEL_WIDTHS = [104, 88, 96, 72];
const LIST_LABEL_WIDTHS = [128, 96, 112];
const REPO_LABEL_WIDTHS = [104, 78];
const sk = (w, h, r, circle) =>
  `<span class="react-loading-skeleton${circle ? " react-loading-skeleton--circle" : ""}" style="width:${w}px;height:${h}px;border-radius:${circle ? "50%" : `${r}px`}"></span>`;

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{width:100%;height:100%;margin:0;overflow:hidden;background:#fff}
${css}
</style></head>
<body>
<div class="workbench-skeleton" id="root" role="status" aria-busy="true" aria-label="Loading workbench">
  <aside class="workbench-skeleton__sidebar" aria-hidden="true">
    <div class="workbench-skeleton__sidebar-head">${sk(92, 13, 4)}</div>
    <div class="workbench-skeleton__nav">
      ${NAV_LABEL_WIDTHS.map((w) => `<div class="workbench-skeleton__nav-row">${sk(14, 14, 0, true)}${sk(w, 11, 4)}</div>`).join("")}
    </div>
    <div class="workbench-skeleton__sidebar-section">${sk(64, 10, 3)}</div>
    <div class="workbench-skeleton__list">
      ${LIST_LABEL_WIDTHS.map((w) => `<div class="workbench-skeleton__list-row">${sk(w, 11, 4)}</div>`).join("")}
    </div>
    <div class="workbench-skeleton__sidebar-section">${sk(72, 10, 3)}</div>
    <div class="workbench-skeleton__list">
      ${REPO_LABEL_WIDTHS.map((w) => `<div class="workbench-skeleton__list-row">${sk(11, 11, 0, true)}${sk(w, 11, 4)}</div>`).join("")}
    </div>
  </aside>
  <section class="workbench-skeleton__main" aria-hidden="true">
    <header class="workbench-skeleton__toolbar">${sk(148, 13, 4)}${sk(72, 13, 4)}</header>
    <div class="workbench-skeleton__stage">
      ${sk(44, 40, 10)}
      ${sk(228, 20, 6)}
      ${sk(168, 11, 4)}
      <div class="workbench-skeleton__composer">${sk(720, 64, 12)}</div>
    </div>
  </section>
</div>
</body></html>`;

const tmpDir = mkdtempSync(join(tmpdir(), "ninide-sk-static-"));
writeFileSync(join(tmpDir, "index.html"), html, "utf8");

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.NODE_OPTIONS;

const app = await _electron.launch({
  args: [`--user-data-dir=${mkdtempSync(join(tmpdir(), "ninide-sk-prof-"))}`, "--disable-gpu"],
  executablePath: process.env.NINIDE_ELECTRON_PATH ?? join(ROOT, "node_modules/.bin/electron"),
  cwd: tmpDir,
  timeout: 60_000,
  env,
});

let exitCode = 0;
try {
  const page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1440, 900)).catch(() => {});
  await page.goto(`file://${join(tmpDir, "index.html").replace(/\\/g, "/")}`);
  await page.waitForSelector(".react-loading-skeleton", { timeout: 15_000 });
  // The window must be visible and focused for Chromium to run CSS animations.
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win?.show();
    win?.focus();
  }).catch(() => {});
  await page.waitForTimeout(600);

  const report = await page.evaluate(() => {
    const boxes = [...document.querySelectorAll(".react-loading-skeleton")];
    const collapsed = [];
    boxes.forEach((el, i) => {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) collapsed.push({ index: i, w: Math.round(r.width), h: Math.round(r.height) });
    });
    const first = boxes[0];
    const cs = first ? getComputedStyle(first) : null;
    const after = first ? getComputedStyle(first, "::after") : null;
    return {
      total: boxes.length,
      collapsed,
      display: cs?.display ?? null,
      background: cs?.backgroundColor ?? null,
      pseudoAnimationName: after?.animationName ?? null,
      pseudoAnimationDuration: after?.animationDuration ?? null,
      pseudoDisplay: after?.display ?? null,
      pseudoHighlight: (after?.backgroundImage ?? "").includes("linear-gradient"),
      docW: document.documentElement.scrollWidth,
      docH: document.documentElement.scrollHeight,
    };
  });

  await page.screenshot({ path: join(OUT_DIR, "shell-skeleton-view.png") });

  const okGeom = report.collapsed.length === 0;
  // The shimmer lives on the ::after pseudo-element, not on the host element.
  const okAnim = report.pseudoAnimationName === "react-loading-skeleton";
  const okShimmer = report.pseudoDisplay === "block" && report.pseudoHighlight;
  const okBg = !!report.background && report.background !== "rgba(0, 0, 0, 0)" && report.background !== "transparent";
  const okDisplay = report.display === "inline-flex";

  console.log("── workbench shell skeleton ──");
  console.log("total skeleton boxes :", report.total);
  console.log("collapsed boxes      :", report.collapsed.length, okGeom ? "" : JSON.stringify(report.collapsed));
  console.log("display              :", report.display, okDisplay ? "OK" : "UNEXPECTED");
  console.log("background           :", report.background, okBg ? "OK" : "TRANSPARENT");
  console.log("::after animation    :", report.pseudoAnimationName, report.pseudoAnimationDuration, okAnim ? "OK" : "MISSING");
  console.log("::after shimmer      :", report.pseudoDisplay, report.pseudoHighlight ? "+ gradient" : "no gradient", okShimmer ? "OK" : "MISSING");
  console.log("doc size             :", `${report.docW}x${report.docH}`);
  console.log("screenshot           :", join(OUT_DIR, "shell-skeleton-view.png"));

  if (!okGeom || !okAnim || !okShimmer || !okBg || !okDisplay) exitCode = 1;
  console.log(exitCode === 0 ? "RESULT: PASS" : "RESULT: FAIL");
} catch (err) {
  console.error("probe error:", err.message);
  exitCode = 1;
} finally {
  await app.close().catch(() => {});
}
process.exit(exitCode);

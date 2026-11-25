 










import { _electron as electron } from "playwright";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const root = "/Users/louloulin/appx/NinIDE";
const report = { steps: [], ok: false, pageErrors: [] };
const step = (name, ok, detail) =>
  report.steps.push({ step: name, ok: Boolean(ok), detail });

const userData = mkdtempSync(join(tmpdir(), "ob-r65-"));
const app = await electron.launch({
  args: [`--user-data-dir=${userData}`, root],
  executablePath: join(root, "node_modules", ".bin", "electron"),
  cwd: root,
  timeout: 60000,
  env: { ...process.env, ELECTRON_RENDERER_URL: "", NINIDE_DEBUG_UI: "0" },
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  const page = await app.firstWindow();
  page.on("pageerror", (e) => report.pageErrors.push(String(e?.message ?? e)));
  await page.waitForLoadState("domcontentloaded", { timeout: 30000 });
  await page.waitForFunction(() => Boolean(window.api?.apiVersion === 1), undefined, { timeout: 40000 });

   
  await page.evaluate(() => {
    try {
      const done = JSON.stringify({
        version: 1, status: "done", index: 0, steps: [],
        startedAt: Date.now(), updatedAt: Date.now(), completedAt: Date.now(),
      });
      window.localStorage.setItem("ninide.onboarding.state", done);
      window.localStorage.setItem("ninide.tour.state", "seen");
    } catch {   }
  }).catch(() => {});
   
   
   
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(window.api?.apiVersion === 1), undefined, { timeout: 40000 });
  await sleep(2000);
   
  const maskGone = await page.evaluate(() => !document.querySelector("[data-testid='onboarding-wizard']"));
  report.onboardingCleared = maskGone;

   
  const allSeparators = await page.evaluate(() => {
    return Array.from(document.querySelectorAll("[role='separator']")).map((h) => {
      const w = h.closest("[data-resizable-edge]");
      return {
        label: h.getAttribute("aria-label"),
        ariaMin: h.getAttribute("aria-valuemin"),
        ariaMax: h.getAttribute("aria-valuemax"),
        edge: w?.getAttribute("data-resizable-edge"),
        wrapperClass: w?.className,
      };
    });
  });
  report.allSeparators = allSeparators;
  const handleInfo = await page.evaluate(() => {
    const handle = document.querySelector(".app__sidebar-shell [role='separator']");
    if (!handle) return { found: false };
    const wrapper = handle.closest("[data-resizable-edge]");
    const wrapperWidth = wrapper ? wrapper.getBoundingClientRect().width : null;
    return {
      found: true,
      edge: wrapper?.getAttribute("data-resizable-edge"),
      label: handle.getAttribute("aria-label"),
      ariaMin: handle.getAttribute("aria-valuemin"),
      ariaMax: handle.getAttribute("aria-valuemax"),
      wrapperWidth,
    };
  });
  step("handle 存在且 edge=right", handleInfo.found && handleInfo.edge === "right", handleInfo);
  step("handle aria 范围 260-480", handleInfo.ariaMin === "260" && handleInfo.ariaMax === "480", handleInfo);
  step("默认 wrapper 宽度介于 260-480", typeof handleInfo.wrapperWidth === "number" && handleInfo.wrapperWidth >= 260 && handleInfo.wrapperWidth <= 480, handleInfo);

   
   
   
   
   
  const handleBox = await page.evaluate(() => {
    const handle = document.querySelector(".app__sidebar-shell [role='separator']");
    if (!handle) return null;
    const r = handle.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  if (!handleBox) throw new Error("handle not found");

   
  await page.mouse.move(handleBox.x, handleBox.y);
  await page.mouse.down();
  await page.mouse.move(handleBox.x + 30, handleBox.y, { steps: 4 });
  await page.mouse.move(handleBox.x + 60, handleBox.y, { steps: 4 });
  await page.mouse.up();
  await sleep(400);

  const afterDrag = await page.evaluate(() => {
    const wrapper = document.querySelector(".app__sidebar-shell");
    const w = wrapper?.getBoundingClientRect().width ?? null;
    return { wrapperWidth: w, stored: window.localStorage.getItem("ninide.sidebar.width") };
  });
  step("拖拽 +60px 后 wrapper 宽度变化", typeof afterDrag.wrapperWidth === "number" && afterDrag.wrapperWidth > 320, afterDrag);
  step("拖拽后 localStorage 写入新宽度", afterDrag.stored !== null && Number(afterDrag.stored) >= 260, afterDrag);

   
  const handleBox2 = await page.evaluate(() => {
    const handle = document.querySelector(".app__sidebar-shell [role='separator']");
    if (!handle) return null;
    const r = handle.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  if (handleBox2) {
    await page.mouse.move(handleBox2.x, handleBox2.y);
    await page.mouse.down();
    await page.mouse.move(handleBox2.x - 100, handleBox2.y, { steps: 6 });
    await page.mouse.move(handleBox2.x - 200, handleBox2.y, { steps: 6 });
    await page.mouse.up();
    await sleep(400);
  }
  const afterClampMin = await page.evaluate(() => {
    const w = document.querySelector(".app__sidebar-shell")?.getBoundingClientRect().width;
    return { wrapperWidth: w, stored: window.localStorage.getItem("ninide.sidebar.width") };
  });
  step("拖到极小被 clamp 到 260", Math.round(afterClampMin.wrapperWidth) === 260, afterClampMin);

   
  const handleBox3 = await page.evaluate(() => {
    const handle = document.querySelector(".app__sidebar-shell [role='separator']");
    if (!handle) return null;
    const r = handle.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  if (handleBox3) {
    await page.mouse.move(handleBox3.x, handleBox3.y);
    await page.mouse.down();
    await page.mouse.move(handleBox3.x + 300, handleBox3.y, { steps: 6 });
    await page.mouse.move(handleBox3.x + 600, handleBox3.y, { steps: 6 });
    await page.mouse.up();
    await sleep(400);
  }
  const afterClampMax = await page.evaluate(() => {
    const w = document.querySelector(".app__sidebar-shell")?.getBoundingClientRect().width;
    return { wrapperWidth: w, stored: window.localStorage.getItem("ninide.sidebar.width") };
  });
  step("拖到极大被 clamp 到 480", Math.round(afterClampMax.wrapperWidth) === 480, afterClampMax);

   
  await app.close();
  const app2 = await electron.launch({
    args: [`--user-data-dir=${userData}`, root],
    executablePath: join(root, "node_modules", ".bin", "electron"),
    cwd: root,
    timeout: 60000,
    env: { ...process.env, ELECTRON_RENDERER_URL: "", NINIDE_DEBUG_UI: "0" },
  });
  const page2 = await app2.firstWindow();
  await page2.waitForFunction(() => Boolean(window.api?.apiVersion === 1), undefined, { timeout: 40000 });
  await sleep(2500);
  const afterRestart = await page2.evaluate(() => {
    const w = document.querySelector(".app__sidebar-shell")?.getBoundingClientRect().width;
    return { wrapperWidth: w, stored: window.localStorage.getItem("ninide.sidebar.width") };
  });
  step("重启后 wrapper 宽度从 localStorage 恢复为 480", Math.round(afterRestart.wrapperWidth) === 480, afterRestart);
  await app2.close().catch(() => {});

  report.ok = report.pageErrors.length === 0 && report.steps.every((s) => s.ok);
} catch (error) {
  report.error = String(error?.message ?? error);
} finally {
  try { await app.close(); } catch {   }
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.ok ? 0 : 1);
}

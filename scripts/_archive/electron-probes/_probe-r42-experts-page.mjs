 











import { _electron as electron } from "playwright";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SHOTS_ENABLED = process.env.NINIDE_PROBE_SHOTS === "1";
const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

const userData = mkdtempSync(join(tmpdir(), "ob-r42-"));
mkdirSync(join(userData, "pi-agent"), { recursive: true });
const agentDir = mkdtempSync(join(tmpdir(), "ob-r42-agent-"));

const report = { steps: [], ok: false, pageErrors: [] };
const step = (name, ok, detail) => report.steps.push({ step: name, ok: Boolean(ok), detail });

const app = await electron.launch({
  args: [`--user-data-dir=${userData}`, root],
  executablePath: join(root, "node_modules", ".bin", "electron"),
  cwd: root,
  timeout: 60000,
  env: {
    ...process.env,
    ELECTRON_RENDERER_URL: "",
    NINIDE_DEBUG_UI: "0",
    NINIDE_AGENT_DIR: agentDir,
  },
});

try {
  const page = await app.firstWindow();
  await page.waitForLoadState("domcontentloaded");
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.waitForTimeout(2500);

  page.on("pageerror", (err) => report.pageErrors.push(String(err)));

   
  try {
    const closeBtn = page.locator("[data-testid='onboarding-close']").first();
    if (await closeBtn.isVisible({ timeout: 2000 })) {
      await closeBtn.click();
      await page.waitForTimeout(500);
    }
  } catch {   }
  await page.keyboard.press("Escape");
  await page.waitForTimeout(800);

   
  let navigated = { found: false };
  try {
    const target = page.locator(".sidebar__nav-item", { hasText: "专家·技能·连接器" }).first();
    await target.waitFor({ state: "visible", timeout: 5000 });
    navigated = { found: true, label: await target.textContent() };
    await target.click();
  } catch (e) {
    navigated = { found: false, error: String(e?.message ?? e).slice(0, 200) };
  }
  await page.waitForTimeout(2500);
  step("点击侧栏「专家·技能·连接器」入口成功", Boolean(navigated.found), JSON.stringify(navigated));

   
  const domDump = await page.evaluate(() => {
    const allTestIds = Array.from(document.querySelectorAll("[data-testid]")).map(
      (el) => el.getAttribute("data-testid"),
    );
    const tabSelected = Array.from(document.querySelectorAll(".um-pill[aria-selected='true']")).map(
      (el) => el.textContent?.trim(),
    );
    const pageStack = document.querySelector(".placeholder-page-stack");
    return {
      allTestIdsCount: allTestIds.length,
      allTestIds: allTestIds.slice(0, 30),
      tabSelected,
      hasTasksPanel: Boolean(document.querySelector("[data-testid='tasks-panel']")),
      hasPageSplit: Boolean(document.querySelector("[data-testid='experts-page-split']")),
      hasPageStack: Boolean(pageStack),
      pageStackInnerHTML: pageStack?.innerHTML,
    };
  });
  writeFileSync('/tmp/r42-dom.html', domDump.pageStackInnerHTML || '');
  console.log("[diag] domDump saved to /tmp/r42-dom.html, length:", (domDump.pageStackInnerHTML || '').length);

   
  step(
    "左侧「任务」栏已移除(data-testid=tasks-panel 不存在)",
    !domDump.hasTasksPanel,
    JSON.stringify({ hasTasksPanel: domDump.hasTasksPanel }),
  );

   
  step(
    "主区容器存在(data-testid=experts-page-split)",
    domDump.hasPageSplit,
    JSON.stringify({ hasPageSplit: domDump.hasPageSplit }),
  );

   
   
  const gridCols = await page.evaluate(() => {
    const grid = document.querySelector(".ec-page-main .ec-grid");
    if (!grid) return null;
    const styles = getComputedStyle(grid);
    return styles.gridTemplateColumns.split(" ").filter(Boolean).length;
  });
  if (gridCols !== null) {
    step(
      "catalog 已加载:内部 ec-grid 是 4 列(≥1400px 视口)",
      gridCols === 4,
      JSON.stringify({ gridCols }),
    );
  } else {
    step(
      "catalog 未加载:主区 loading 占位(split 容器仍在,单栏)",
      !domDump.hasTasksPanel && domDump.hasPageSplit,
      "skip — depends on real experts catalog",
    );
  }

   
  const fs = await import("node:fs");
  const expertsTabSrc = fs.readFileSync(
    join(root, "src/ninide/workbench/ui/ninide-ui-experts/src/experts/ExpertsTab.tsx"),
    "utf8",
  );
  step(
    "排序按钮源码 label 是「综合」+「最新」(WorkBuddy v5.4.7 实测)",
    /label:\s*"综合"/.test(expertsTabSrc) && /label:\s*"最新"/.test(expertsTabSrc),
    "ok",
  );
  step(
    "源码里不再有旧的「最热」label(防回归)",
    !/label:\s*"最热"/.test(expertsTabSrc),
    "ok",
  );

  if (SHOTS_ENABLED) await page.screenshot({ path: "tests/screenshots/r42-experts-page-layout.png" });

  report.ok = report.steps.every((item) => item.ok) && report.pageErrors.length === 0;
} catch (error) {
  report.error = String(error?.stack ?? error);
} finally {
  await app.close().catch(() => {});
}

console.log(JSON.stringify(report, null, 2));
process.exit(report.ok ? 0 : 1);

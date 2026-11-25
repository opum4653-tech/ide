 












import { _electron as electron } from "playwright";
import { mkdirSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

 




const SHOTS_ENABLED = process.env.NINIDE_PROBE_SHOTS === "1";

const root = "/Users/louloulin/appx/NinIDE";
const userData = mkdtempSync(join(tmpdir(), "ob-r29-"));
mkdirSync(join(userData, "pi-agent"), { recursive: true });
const agentDir = mkdtempSync(join(tmpdir(), "ob-r29-agent-"));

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

const report = { steps: [], ok: false, pageErrors: [] };

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => report.pageErrors.push(String(error?.message ?? error)));
  await page.waitForLoadState("domcontentloaded", { timeout: 30000 });
  await page.waitForFunction(() => Boolean(window.api?.apiVersion === 1), undefined, { timeout: 40000 });
  await page.waitForTimeout(2500);

   
  await page.click("[data-testid='onboarding-wizard'] [aria-label='关闭引导']").catch(() => {});
  await page.waitForTimeout(400);

   
  await page.evaluate(() => {
    const hit = Array.from(document.querySelectorAll("button, a")).find((el) =>
      (el.textContent ?? "").includes("专家·技能·连接器"),
    );
    if (hit instanceof HTMLElement) hit.click();
  });
  await page.waitForTimeout(2500);

  const pills = await page.evaluate(() => {
    const row = document.querySelector(".um-pills");
    if (!row) return null;
    return Array.from(row.querySelectorAll('[role="tab"]')).map((tab) => ({
      label: (tab.textContent ?? "").trim(),
      selected: tab.getAttribute("aria-selected") === "true",
    }));
  });
  report.pills = pills;
  report.steps.push({
    step: "专家页有四个市场 tab",
    ok: Array.isArray(pills) && pills.length === 4 && pills.some((p) => p.label.includes("插件")),
    detail: JSON.stringify(pills),
  });

   
  const clicked = await page.evaluate(() => {
    const tabs = Array.from(document.querySelectorAll('.um-pills [role="tab"]'));
    const hit = tabs.find((tab) => (tab.textContent ?? "").includes("插件"));
    if (hit instanceof HTMLElement) {
      hit.click();
      return true;
    }
    return false;
  });
  await page.waitForTimeout(3500);

  const panel = await page.evaluate(() => {
    const host = document.querySelector(".um-tab--plugins");
    const text = (host?.textContent ?? "").replace(/\s+/g, " ").trim();
    return {
      mounted: Boolean(host),
      hasMarketplaceBody: Boolean(host && host.childElementCount > 0),
       
       
       
      stats: host?.querySelector(".marketplace-panel__stats")?.textContent?.replace(/\s+/g, " ").trim() ?? null,
      text: text.slice(0, 320),
      searchable: Boolean(host?.querySelector('input[type="search"], input[type="text"]')),
      pluginRows: host?.querySelectorAll("[class*='marketplace-row'], [class*='plugin-row'], li").length ?? 0,
      activeTab: document.querySelector('.um-pills [aria-selected="true"]')?.textContent?.trim() ?? null,
    };
  });
  report.panel = panel;
  report.steps.push({ step: "点得到「插件·市场」", ok: clicked });
  report.steps.push({
    step: "市场面板真的挂载了(此前探针找的是参考实现的 testid,假阴性)",
    ok: Boolean(panel.mounted && panel.hasMarketplaceBody),
    detail: JSON.stringify(panel).slice(0, 400),
  });
  report.steps.push({
    step: "面板切到了插件 tab",
    ok: Boolean(panel.activeTab && panel.activeTab.includes("插件")),
    detail: String(panel.activeTab),
  });

  if (SHOTS_ENABLED) await page.screenshot({ path: "tests/screenshots/r29-market-placeholder.png" });
  report.ok = report.steps.every((step) => step.ok);
} catch (error) {
  report.error = String(error?.stack ?? error);
} finally {
  await app.close().catch(() => {});
}

console.log(JSON.stringify(report, null, 2));
process.exit(report.ok ? 0 : 1);

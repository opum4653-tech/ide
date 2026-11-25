 
















import { _electron as electron } from "playwright";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SHOTS_ENABLED = process.env.NINIDE_PROBE_SHOTS === "1";
const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

const userData = mkdtempSync(join(tmpdir(), "ob-r38-"));
mkdirSync(join(userData, "pi-agent"), { recursive: true });
const agentDir = mkdtempSync(join(tmpdir(), "ob-r38-agent-"));
const workspace = mkdtempSync(join(tmpdir(), "ob-r38-ws-"));

const report = { steps: [], ok: false, pageErrors: [] };
const step = (name, ok, detail) =>
  report.steps.push({ step: name, ok: Boolean(ok), detail });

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

const snapshot = (page) =>
  page.evaluate(() => {
    const q = (sel) => document.querySelector(sel);
    const audit = q("[data-testid='extension-audit-panel']");
    return {
      hasPanel: Boolean(q("[data-testid='policy-panel']")),
      hasPolicySection: Boolean(q("[data-testid='policy-section-extension-policy']")),
      hasAuditSection: Boolean(q("[data-testid='policy-section-extension-audit']")),
      hasEditor: Boolean(q("[data-testid='extension-policy-editor']")),
      hasAllowlist: Boolean(q("[data-testid='extension-policy-allowlist']")),
      hasDenylist: Boolean(q("[data-testid='extension-policy-denylist']")),
      sections: Array.from(document.querySelectorAll("[data-testid^='policy-section-']")).map((el) =>
        el.getAttribute("data-testid"),
      ),
      reportCount: audit ? Number(audit.getAttribute("data-report-count") ?? "-1") : -1,
      emptyState: Boolean(q("[data-testid='extension-audit-empty']")),
      noDecisions: Boolean(q("[data-testid='extension-audit-no-decisions']")),
      decisionCount: Number(
        (q("[data-testid='extension-audit-last-decision-count']")?.textContent ?? "-1").trim(),
      ),
      rows: Array.from(document.querySelectorAll("[data-testid='extension-audit-row']")).map((el) => ({
        id: el.getAttribute("data-decision-id"),
        action: el.getAttribute("data-action"),
      })),
      status: (q("[data-testid='extension-policy-status']")?.textContent ?? "").trim(),
    };
  });

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => report.pageErrors.push(String(error?.message ?? error)));
  await page.waitForLoadState("domcontentloaded", { timeout: 30000 });
  await page.waitForFunction(() => Boolean(window.api?.apiVersion === 1), undefined, {
    timeout: 40000,
  });
  await page.waitForTimeout(2500);
  await page
    .click("[data-testid='onboarding-wizard'] [aria-label='关闭引导']", { timeout: 2000 })
    .catch(() => {});
  await page.waitForTimeout(400);

  const created = await page.evaluate(async (cwd) => {
    try {
      return await window.api.invoke("agent:new-session", { cwd });
    } catch (error) {
      return { error: String(error) };
    }
  }, workspace);
  const sessionId =
    created && typeof created === "object" && typeof created.sessionId === "string"
      ? created.sessionId
      : null;
  step("agent:new-session 真的建出会话", Boolean(sessionId), JSON.stringify(created).slice(0, 140));
  if (!sessionId) throw new Error("无法创建会话,后续步骤全部无意义");

  await page.evaluate(
    ([sid, cwd]) => {
      localStorage.setItem("ninide.active-session", JSON.stringify({ sessionId: sid, cwd }));
    },
    [sessionId, created.cwd ?? workspace],
  );
  await page.reload();
  await page.waitForFunction(() => Boolean(window.api?.apiVersion === 1), undefined, {
    timeout: 40000,
  });
  await page.waitForTimeout(3200);
  await page
    .click("[data-testid='onboarding-wizard'] [aria-label='关闭引导']", { timeout: 2000 })
    .catch(() => {});
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(400);

   
  await page.hover(".sidebar__more-wrap");
  await page.waitForTimeout(400);
  const clicked = await page.evaluate(() => {
    const items = Array.from(document.querySelectorAll(".sidebar__more-item"));
    const hit = items.find((el) => (el.textContent ?? "").includes("策略设置"));
    if (!(hit instanceof HTMLElement)) return false;
    hit.click();
    return true;
  });
  await page.waitForTimeout(1600);
  const opened = await snapshot(page);
  step("「更多」→「策略设置」菜单项可点", clicked, JSON.stringify({ clicked }));
  step("策略设置面板真的打开了", opened.hasPanel, JSON.stringify({ hasPanel: opened.hasPanel }));

   
  step(
    "插件准入名单区块在(策略设置不再只有写死的 4 块)",
    opened.hasPolicySection && opened.hasEditor && opened.hasAllowlist && opened.hasDenylist,
    JSON.stringify({
      hasPolicySection: opened.hasPolicySection,
      hasEditor: opened.hasEditor,
      hasAllowlist: opened.hasAllowlist,
      hasDenylist: opened.hasDenylist,
    }),
  );
  step(
    "插件策略审计区块在(audit 面板第一次有了消费者)",
    opened.hasAuditSection,
    JSON.stringify({ hasAuditSection: opened.hasAuditSection, sections: opened.sections }),
  );
  step(
    "区块按 order 排序(准入名单 50 在审计 60 之前)",
    JSON.stringify(opened.sections) ===
      JSON.stringify([
        "policy-section-extension-policy",
        "policy-section-extension-audit",
      ]),
    JSON.stringify(opened.sections),
  );

  const baselineReports = opened.reportCount;
  step(
    "审计面板已订阅策略报告(有 report-count,空态文案不再是英文 awaiting)",
    baselineReports >= 0,
    JSON.stringify({ reportCount: baselineReports, emptyState: opened.emptyState }),
  );

  if (SHOTS_ENABLED) await page.screenshot({ path: "tests/screenshots/r38-policy-sections.png" });

   
  await page.fill("[data-testid='extension-policy-denylist']", "pi-sketchy\npi-untested");
  await page.click("[data-testid='extension-policy-save']");
  await page.waitForTimeout(2500);
  const afterSave = await snapshot(page);
  step(
    "保存有反馈(不是静默失败)",
    afterSave.status.length > 0,
    JSON.stringify({ status: afterSave.status }),
  );
  const readBack = await page.evaluate(async () => {
    try {
      return await window.api.invoke("agent:extension-policy-get");
    } catch (error) {
      return { error: String(error) };
    }
  });
  step(
    "拒绝名单真的落盘(IPC 读回含 pi-sketchy)",
    Array.isArray(readBack?.denylistPackageNames) &&
      readBack.denylistPackageNames.includes("pi-sketchy"),
    JSON.stringify(readBack).slice(0, 200),
  );

  if (SHOTS_ENABLED) await page.screenshot({ path: "tests/screenshots/r38-policy-audit.png" });

   
  let auditNow = afterSave;
  for (let i = 0; i < 12 && auditNow.rows.length === 0; i += 1) {
    await page.waitForTimeout(800);
    auditNow = await snapshot(page);
  }
  step(
    "保存后审计面板收到策略报告(解析次数增加)",
    auditNow.reportCount > baselineReports && !auditNow.emptyState,
    JSON.stringify({
      before: baselineReports,
      after: auditNow.reportCount,
      emptyState: auditNow.emptyState,
    }),
  );
   
   
   
   
  const rowsConsistent =
    auditNow.rows.length > 0 &&
    auditNow.rows.length === auditNow.decisionCount &&
    auditNow.rows.every((row) => typeof row.action === "string");
  const zeroConsistent = auditNow.rows.length === 0 && auditNow.decisionCount === 0 && auditNow.noDecisions;
  step(
    "审计面板与最新报告一致(逐条决策行,或明确说明没有已配置扩展)",
    rowsConsistent || zeroConsistent,
    JSON.stringify({
      rows: auditNow.rows.slice(0, 6),
      decisionCount: auditNow.decisionCount,
      noDecisions: auditNow.noDecisions,
      branch: rowsConsistent ? "rows" : zeroConsistent ? "zero" : "inconsistent",
    }),
  );

  report.ok = report.steps.every((item) => item.ok) && report.pageErrors.length === 0;
} catch (error) {
  report.error = String(error?.stack ?? error);
} finally {
  await app.close().catch(() => {});
}

console.log(JSON.stringify(report, null, 2));
process.exit(report.ok ? 0 : 1);

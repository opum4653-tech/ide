 


















import { _electron as electron } from "playwright";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const root = "/Users/louloulin/appx/NinIDE";
const report = { steps: [], ok: false, pageErrors: [] };
const step = (name, ok, detail) =>
  report.steps.push({ step: name, ok: Boolean(ok), detail });

const userData = mkdtempSync(join(tmpdir(), "ob-login-"));
const app = await electron.launch({
  args: [`--user-data-dir=${userData}`, root],
  executablePath: join(root, "node_modules", ".bin", "electron"),
  cwd: root,
  timeout: 60000,
  env: { ...process.env, ELECTRON_RENDERER_URL: "", NINIDE_DEBUG_UI: "0" },
});

try {
  const page = await app.firstWindow();
  page.on("pageerror", (e) => report.pageErrors.push(String(e?.message ?? e)));
  await page.waitForLoadState("domcontentloaded", { timeout: 30000 });
  await page.waitForFunction(() => Boolean(window.api?.apiVersion === 1), undefined, { timeout: 40000 });

   
   
   
  await page.evaluate(() => {
    try {
      const done = JSON.stringify({
        version: 1,
        status: "done",
        index: 0,
        steps: [],
        startedAt: Date.now(),
        updatedAt: Date.now(),
        completedAt: Date.now(),
      });
      window.localStorage.setItem("ninide.onboarding.state", done);
      window.localStorage.setItem("ninide.tour.state", "seen");
    } catch {
       
    }
  }).catch(() => {});

   
   
   
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(window.api?.apiVersion === 1), undefined, { timeout: 40000 });
  await page.waitForTimeout(2000);
  report.onboardingCleared = await page.evaluate(
    () => !document.querySelector("[data-testid='onboarding-wizard']"),
  );
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);

  report.windowsBefore = app.windows().length;
  report.accountStatus = await page.evaluate(async () => {
    try {
      return await window.api.invoke("casdoor:status", undefined);
    } catch (error) {
      return { error: String(error?.message ?? error) };
    }
  });

   
  await page.click(".sidebar__user", { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(500);
  const items = await page.evaluate(() =>
    Array.from(document.querySelectorAll(".sidebar__account-menu .sidebar__account-menu-item")).map(
      (el) => el.textContent?.trim() ?? "",
    ),
  );
  report.menuItems = items;
  step("账户菜单主按钮叫「登录」(不再叫「配置企业登录」)", items.includes("登录") && !items.includes("配置企业登录"), JSON.stringify(items));
  step("账户菜单保留「打开设置」入口(兼容历史功能)", items.includes("打开设置"), JSON.stringify(items));
  step("账户菜单含「发送反馈」(R23 feedback 入口)", items.includes("发送反馈"), JSON.stringify(items));
  step("未配置时 casdoor:status 返回 configuration_needed", report.accountStatus.status === "configuration_needed", JSON.stringify(report.accountStatus));

  const target = "登录";
  const clicked = await page.evaluate((label) => {
    const items = Array.from(document.querySelectorAll(".sidebar__account-menu .sidebar__account-menu-item"));
    const el = items.find((n) => n.textContent?.trim() === label);
    if (!el) return false;
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    return true;
  }, target);
  step(`菜单项「${target}」存在且被点击`, clicked);

  await page.waitForTimeout(1500);

  report.windowsAfter = app.windows().length;
  report.windowUrls = app.windows().map((w) => {
    try {
      return w.url();
    } catch {
      return "<closed>";
    }
  });
  report.after = await page.evaluate(() => {
    const toast = document.querySelector("[class*='toast']");
    const dialog = document.querySelector("[role='dialog'][aria-label='登录']")
      ?? Array.from(document.querySelectorAll("[role='dialog']")).find((d) => /登录/.test(d.getAttribute("aria-label") ?? ""));
    return {
      toastText: toast?.textContent?.trim() ?? null,
      dialogOpen: Boolean(dialog),
      hasForm: Boolean(document.querySelector("[data-testid='casdoor-signin-form']")),
      hasIssuer: Boolean(document.querySelector("[data-testid='casdoor-signin-issuer']")),
      hasClientId: Boolean(document.querySelector("[data-testid='casdoor-signin-client-id']")),
      hasEnterprise: Boolean(document.querySelector("[data-testid='casdoor-signin-enterprise']")),
      casdoorWindowFlag: Boolean(document.querySelector("[data-casdoor-window]")),
    };
  });

  step("未配置时不假装能登录(没有新窗口)", report.windowsAfter === report.windowsBefore, { before: report.windowsBefore, after: report.windowsAfter });
  step("点「登录」后 overlay.sign-in 对话框真的弹出", report.after.dialogOpen, JSON.stringify(report.after));
  step("对话框里有 issuer / clientId 输入框(未配置时不跳设置)", report.after.hasIssuer && report.after.hasClientId && report.after.hasEnterprise, JSON.stringify(report.after));
  step("界面上不出现运维术语 casdoor://localhost/callback", !(report.after.toastText ?? "").includes("casdoor://localhost/callback"), { toastText: report.after.toastText });

  report.ok = report.pageErrors.length === 0 && report.steps.every((s) => s.ok);
} catch (error) {
  report.error = String(error?.message ?? error);
} finally {
  await app.close().catch(() => {});
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.ok ? 0 : 1);
}

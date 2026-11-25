 













import { _electron as electron } from "playwright";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const THEMES = [
  "claude", "ninide", "ninide-dark", "white", "black",
  "midnight-ocean", "aurora", "ember", "forest", "cyber",
  "paper", "sakura", "meadow", "sky", "lavender",
  "win95", "winxp", "matrix", "apple",
];

const GOOGLE_FONTS = [
  "Space+Grotesk:wght@400;500;600;700",
  "Playfair+Display:wght@400;500;600;700",
  "JetBrains+Mono:wght@400;500;700",
  "Cardo:wght@400;700",
];

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const outDir = join(root, "tests", "screenshots", "r53-themes");
mkdirSync(outDir, { recursive: true });

const userData = mkdtempSync(join(tmpdir(), "ob-r53-"));
mkdirSync(join(userData, "pi-agent"), { recursive: true });
const agentDir = mkdtempSync(join(tmpdir(), "ob-r53-agent-"));

const app = await electron.launch({
  args: [`--user-data-dir=${userData}`, root],
  executablePath: join(root, "node_modules", ".bin", "electron"),
  cwd: root,
  timeout: 60000,
  env: { ...process.env, ELECTRON_RENDERER_URL: "", NINIDE_DEBUG_UI: "0", NINIDE_AGENT_DIR: agentDir },
});

const steps = [];
const step = (name, ok, detail) => steps.push({ step: name, ok: Boolean(ok), detail });

try {
  const page = await app.firstWindow();
  await page.waitForLoadState("domcontentloaded");
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(2500);

  try {
    const c = page.locator("[data-testid='onboarding-close']").first();
    if (await c.isVisible({ timeout: 2000 })) { await c.click(); await page.waitForTimeout(400); }
  } catch {   }
  await page.keyboard.press("Escape");
  await page.waitForTimeout(600);

   
  await page.evaluate((families) => {
    const head = document.head;
    for (const f of families) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = `https://fonts.googleapis.com/css2?family=${f}&display=swap`;
      head.appendChild(link);
    }
  }, GOOGLE_FONTS);

   
   
   
  try {
    await Promise.race([
      page.evaluate(() => document.fonts.ready),
      page.waitForTimeout(8000),
    ]);
    step("Google Fonts preload 完成(或 8s 兜底超时)", true, "");
  } catch (err) {
    step("Google Fonts preload 完成(或 8s 兜底超时)", false, String(err).slice(0, 160));
  }

   
  const trigger = page.locator("[data-testid='theme-menu-button']").first();
  step("ThemeMenuButton 触发器可见", await trigger.isVisible().catch(() => false), "");

  const failed = [];
  const switched = [];
  for (const name of THEMES) {
    try {
      await trigger.click();
      await page.waitForTimeout(220);
      const card = page.locator(`[data-theme-name='${name}']`).first();
      await card.scrollIntoViewIfNeeded().catch(() => {});
      await card.click({ timeout: 3000 });
      await page.waitForFunction(
        (target) => document.documentElement.getAttribute("data-theme-name") === target,
        name,
        { timeout: 4000 },
      );
      await page.waitForTimeout(350);
      await page.screenshot({ path: join(outDir, `${name}.png`) });
      switched.push(name);
    } catch (err) {
      failed.push({ name, error: String(err).slice(0, 160) });
    }
  }
  step(
    `19 套主题全部截图成功(${switched.length}/${THEMES.length})`,
    failed.length === 0,
    failed.length ? `failed=${JSON.stringify(failed).slice(0, 400)} dir=${outDir}` : `dir=${outDir}`,
  );

   
  try {
    await trigger.click();
    await page.waitForTimeout(220);
    await page.locator("[data-theme-name='ninide']").first().click({ timeout: 3000 });
    await page.waitForFunction(
      () => document.documentElement.getAttribute("data-theme-name") === "ninide",
      null,
      { timeout: 3000 },
    );
    step("收尾切回 ninide 主题", true, "");
  } catch (err) {
    step("收尾切回 ninide 主题", false, String(err).slice(0, 160));
  }
} finally {
  await app.close();
}

const ok = steps.every((s) => s.ok);
console.log(JSON.stringify({ ok, steps }, null, 2));
process.exit(ok ? 0 : 1);

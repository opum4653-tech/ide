 



















import { _electron as electron } from "playwright";
import { mkdirSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

 




const SHOTS_ENABLED = process.env.NINIDE_PROBE_SHOTS === "1";

const root = "/Users/louloulin/appx/NinIDE";
const userData = mkdtempSync(join(tmpdir(), "ob-r30-"));
mkdirSync(join(userData, "pi-agent"), { recursive: true });
const agentDir = mkdtempSync(join(tmpdir(), "ob-r30-agent-"));

const app = await electron.launch({
  args: [`--user-data-dir=${userData}`, root],
  executablePath: join(root, "node_modules", ".bin", "electron"),
  cwd: root,
  timeout: 60000,
  env: { ...process.env, ELECTRON_RENDERER_URL: "", NINIDE_DEBUG_UI: "0", NINIDE_AGENT_DIR: agentDir },
});

const report = { widths: {}, composer: null, pageErrors: [] };

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => report.pageErrors.push(String(error?.message ?? error)));
  await page.waitForLoadState("domcontentloaded", { timeout: 30000 });
  await page.waitForFunction(() => Boolean(window.api?.apiVersion === 1), undefined, { timeout: 40000 });
  await page.waitForTimeout(2500);
  await page.click("[data-testid='onboarding-wizard'] [aria-label='关闭引导']").catch(() => {});
  await page.waitForTimeout(500);

  const measure = () =>
    page.evaluate(() => {
      const rect = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.x), w: Math.round(r.width), right: Math.round(r.right) };
      };
      const left = rect(".main-topbar__left");
      const right = rect(".main-topbar__right");
      const center = rect(".main-topbar__center");
      const search = rect(".main-topbar__search");
      const cs = search ? getComputedStyle(document.querySelector(".main-topbar__search")) : null;
      const label = document.querySelector(".main-topbar__search-label");
      return {
        window: window.innerWidth,
        centerWidth: center?.w ?? null,
        searchWidth: search?.w ?? null,
        searchDisplay: cs?.display ?? null,
        labelVisible: label ? getComputedStyle(label).display !== "none" : false,
         
        overlapLeft: search && left ? Math.round(left.right - search.x) : null,
        overlapRight: search && right ? Math.round(search.right - right.x) : null,
      };
    });

  for (const width of [1280, 1100, 980, 860, 760]) {
    await page.setViewportSize({ width, height: 860 }).catch(() => {});
    await page.waitForTimeout(600);
    report.widths[width] = await measure();
  }

  await page.setViewportSize({ width: 1100, height: 900 }).catch(() => {});
  await page.waitForTimeout(700);
  report.composer = await page.evaluate(() => {
    const overlay = document.querySelector(".wb-composer__setup-hint");
    if (!overlay) return { found: false };
    const footer = document.querySelector(".wb-composer__footer")?.getBoundingClientRect();
     
    const intruders = Array.from(overlay.querySelectorAll("*"))
      .filter((el) => !el.closest(".wb-sr-only"))
      .filter((el) => {
        const text = (el.textContent ?? "").trim();
        if (!text) return false;
        const r = el.getBoundingClientRect();
        return r.width > 2 && r.height > 2 && footer && r.top >= footer.top - 20 && r.top <= footer.bottom;
      })
      .map((el) => (el.textContent ?? "").trim().slice(0, 40));
    const label = overlay.querySelector(".wb-sr-only");
    return {
      found: true,
      overlayCoversCard: Math.round(overlay.getBoundingClientRect().height) > 100,
      srOnlyLabel: label?.textContent?.trim() ?? null,
      footerIntruders: intruders,
    };
  });

  if (SHOTS_ENABLED) await page.screenshot({ path: "tests/screenshots/r30-header-density.png" });
} catch (error) {
  report.error = String(error?.stack ?? error);
} finally {
  await app.close().catch(() => {});
}
console.log(JSON.stringify(report, null, 2));
process.exit(0);

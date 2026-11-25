 












import { _electron as electron } from "playwright";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SHOTS_ENABLED = process.env.NINIDE_PROBE_SHOTS === "1";
const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

const userData = mkdtempSync(join(tmpdir(), "ob-r43-"));
mkdirSync(join(userData, "pi-agent"), { recursive: true });
const agentDir = mkdtempSync(join(tmpdir(), "ob-r43-agent-"));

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

try {
  const page = await app.firstWindow();
  await page.waitForLoadState("domcontentloaded");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(2500);

  page.on("pageerror", (err) => report.pageErrors.push(String(err)));

   
  try {
    const closeBtn = page.locator("[data-testid='onboarding-close']").first();
    if (await closeBtn.isVisible({ timeout: 2000 })) {
      await closeBtn.click();
      await page.waitForTimeout(500);
    }
  } catch {
     
  }
  await page.keyboard.press("Escape");
  await page.waitForTimeout(800);

   
  const aside = page.locator("aside.sidebar").first();
  await aside.waitFor({ state: "visible", timeout: 5000 });
  step("侧栏 (aside.sidebar) 可见", true, "ok");

   
  const layout = await page.evaluate(() => {
    const aside = document.querySelector("aside.sidebar");
    const scroll = aside?.querySelector(".sidebar__scroll");
    const inner = scroll?.querySelector(".sidebar__scroll-inner");
    if (!aside || !scroll || !inner)
      return {
        ok: false,
        hasAside: Boolean(aside),
        hasScroll: Boolean(scroll),
        hasInner: Boolean(inner),
      };
    const cs = getComputedStyle(scroll);
    return {
      ok: true,
      hasAside: true,
      hasScroll: true,
      hasInner: true,
      scrollTestId: scroll.getAttribute("data-testid"),
      innerTestId: inner.getAttribute("data-testid"),
      overflowY: cs.overflowY,
      flex: cs.flex,
      scrollbarWidth: cs.scrollbarWidth,
      overflowTop: inner.classList.contains("sidebar__scroll-inner--overflow-top"),
      overflowBottom: inner.classList.contains("sidebar__scroll-inner--overflow-bottom"),
    };
  });
  step(
    "滚动容器 .sidebar__scroll 挂载 + data-testid 匹配",
    layout.ok && layout.scrollTestId === "sidebar-scroll",
    JSON.stringify(layout),
  );
  step(
    ".sidebar__scroll 计算样式: overflow-y=auto + flex:1 + scrollbar-width=thin",
    layout.overflowY === "auto" &&
      layout.flex.startsWith("1") &&
      layout.scrollbarWidth === "thin",
    JSON.stringify({
      overflowY: layout.overflowY,
      flex: layout.flex,
      scrollbarWidth: layout.scrollbarWidth,
    }),
  );
  step(
    "内层 .sidebar__scroll-inner 挂载 + data-testid 匹配",
    layout.innerTestId === "sidebar-scroll-inner",
    JSON.stringify({ innerTestId: layout.innerTestId }),
  );

   
  step(
    "无溢出时内层不带 overflow-top / overflow-bottom class",
    !layout.overflowTop && !layout.overflowBottom,
    JSON.stringify({ overflowTop: layout.overflowTop, overflowBottom: layout.overflowBottom }),
  );

   
   
  const sessionOverflow = await page.evaluate(async () => {
    const aside = document.querySelector("aside.sidebar");
    const scroll = aside?.querySelector(".sidebar__scroll");
    const inner = scroll?.querySelector(".sidebar__scroll-inner");
    if (!aside || !scroll || !inner) return { ok: false, reason: "no scroll container" };
     
     
     
     
    Object.defineProperty(scroll, "scrollHeight", {
      value: 2000,
      configurable: true,
    });
    Object.defineProperty(scroll, "clientHeight", {
      value: 400,
      configurable: true,
    });
    Object.defineProperty(scroll, "scrollTop", {
      value: 0,
      configurable: true,
    });
    scroll.dispatchEvent(new Event("scroll"));
    await new Promise((r) => setTimeout(r, 100));
    return {
      ok: true,
      overflowTop: inner.classList.contains("sidebar__scroll-inner--overflow-top"),
      overflowBottom: inner.classList.contains("sidebar__scroll-inner--overflow-bottom"),
    };
  });
  step(
    "scrollTop=0 + 内容溢出:overflow-bottom 出现,overflow-top 不出现",
    sessionOverflow.ok &&
      !sessionOverflow.overflowTop &&
      sessionOverflow.overflowBottom,
    JSON.stringify(sessionOverflow),
  );

  if (SHOTS_ENABLED) {
    await page.screenshot({ path: "tests/screenshots/r43-sidebar-scroll.png" });
  }

  report.ok = report.steps.every((s) => s.ok) && report.pageErrors.length === 0;
} catch (error) {
  report.error = String(error?.stack ?? error);
} finally {
  await app.close().catch(() => {});
}

console.log(JSON.stringify(report, null, 2));
process.exit(report.ok ? 0 : 1);

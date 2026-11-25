 













import { _electron as electron } from "playwright";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const report = { ok: false, themes: {}, problems: [], pageErrors: [] };

const userData = mkdtempSync(join(tmpdir(), "ob-r83-"));
mkdirSync(join(userData, "pi-agent"), { recursive: true });

const app = await electron.launch({
  args: [`--user-data-dir=${userData}`, root],
  executablePath: join(root, "node_modules", ".bin", "electron"),
  cwd: root, timeout: 60_000,
  env: { ...process.env, ELECTRON_RENDERER_URL: "", NINIDE_DEBUG_UI: "0" },
});

try {
  const page = await app.firstWindow();
  page.on("pageerror", (e) => report.pageErrors.push(String(e?.message ?? e)));
  await page.waitForLoadState("domcontentloaded", { timeout: 30_000 });
  await page.waitForFunction(() => Boolean(window.api?.apiVersion === 1), undefined, { timeout: 40_000 });
  await new Promise((r) => setTimeout(r, 2500));

  await page.evaluate(() => {
    window.localStorage.setItem("ninide.onboarding.state", JSON.stringify({
      version: 1, status: "done", index: 0, steps: [], startedAt: Date.now(), updatedAt: Date.now(), completedAt: Date.now(),
    }));
    window.localStorage.setItem("ninide.tour.state", "seen");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(window.api?.apiVersion === 1), undefined, { timeout: 40_000 });
  await new Promise((r) => setTimeout(r, 2500));

   
  const sample = () => page.evaluate(() => {
    const cs = (el) => (el ? getComputedStyle(el) : null);
    const rootCS = getComputedStyle(document.documentElement);
    const menu = document.querySelector(".slash-commands");
    const header = document.querySelector(".slash-commands__header");
    const items = [...document.querySelectorAll(".slash-commands__item")];
    const active = document.querySelector(".slash-commands__item--active");
    const name = document.querySelector(".slash-commands__name");
    const desc = document.querySelector(".slash-commands__desc");
    const source = document.querySelector(".slash-commands__source");
    const pick = (el, props) => {
      const s = cs(el);
      if (!s) return null;
      const out = {};
      for (const p of props) out[p] = s.getPropertyValue(p);
      return out;
    };
    const BOX = ["background-color", "color", "border-top-color", "border-top-width"];
    return {
      themeAttr: document.documentElement.getAttribute("data-theme"),
      themeName: document.documentElement.getAttribute("data-theme-name"),
      menuFound: Boolean(menu),
      itemCount: items.length,
      tokens: {
        bgElevated: rootCS.getPropertyValue("--wb-bg-elevated").trim(),
        bgSecondary: rootCS.getPropertyValue("--wb-bg-secondary").trim(),
        bgTertiary: rootCS.getPropertyValue("--wb-bg-tertiary").trim(),
        bgHover: rootCS.getPropertyValue("--wb-bg-hover").trim(),
        bgActive: rootCS.getPropertyValue("--wb-bg-active").trim(),
        textStrong: rootCS.getPropertyValue("--wb-text-strong").trim(),
        textMedium: rootCS.getPropertyValue("--wb-text-medium").trim(),
        textTertiary: rootCS.getPropertyValue("--wb-text-tertiary").trim(),
        borderDefault: rootCS.getPropertyValue("--wb-border-default").trim(),
      },
      menu: pick(menu, BOX),
      header: pick(header, [...BOX, "font-size"]),
      item: pick(items[0], BOX),
      activeItem: pick(active, BOX),
      name: pick(name, ["color", "font-size"]),
      desc: pick(desc, ["color", "font-size"]),
      source: pick(source, ["color", "font-size"]),
    };
  });

   
  async function runTheme(themeName, expectAttr) {
    await page.evaluate((name) => {
      window.localStorage.setItem("ninide.theme.name", name);
       
      window.localStorage.setItem("ninide.theme", name);
    }, themeName);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => Boolean(window.api?.apiVersion === 1), undefined, { timeout: 40_000 });
    await new Promise((r) => setTimeout(r, 2500));

    const composer = page.locator("textarea.wb-composer__input").first();
    await composer.waitFor({ state: "visible", timeout: 30_000 });
    await composer.click();
    await composer.fill("");
    await composer.type("/", { delay: 30 });
    await new Promise((r) => setTimeout(r, 1200));

    const data = await sample();
    report.themes[themeName] = data;
    return data;
  }

  await runTheme("ninide", "light");
  await runTheme("ninide-dark", "dark");

   












  const contrast = await page.evaluate((themes) => {
     











    const cv = document.createElement("canvas");
    cv.width = cv.height = 1;
    const ctx = cv.getContext("2d", { willReadFrequently: true });
     
    const toRgba = (input, backdrop) => {
      if (!input) return backdrop ?? null;
      ctx.clearRect(0, 0, 1, 1);
      if (backdrop) {
        ctx.fillStyle = `rgb(${backdrop.r} ${backdrop.g} ${backdrop.b})`;
        ctx.fillRect(0, 0, 1, 1);
      }
       
      ctx.fillStyle = "#000001";
      const before = ctx.fillStyle;
      ctx.fillStyle = String(input);
      if (ctx.fillStyle === before && String(input).replace(/\s/g, "").toLowerCase() !== "#000001") {
        return backdrop ?? null;
      }
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return { r: d[0], g: d[1], b: d[2] };
    };
    const lum = ({ r, g, b }) => {
      const f = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const ratio = (a, b) => {
      if (!a || !b) return null;
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };

    const problems = [];
    const measured = {};
    for (const [theme, d] of Object.entries(themes)) {
      if (!d.menuFound) { problems.push(`${theme}: 补全菜单没打开,无法体检`); continue; }
       
      const menuBg = toRgba(d.menu?.["background-color"]);
       
      const headerBg = toRgba(d.header?.["background-color"], menuBg);
      const activeBg = toRgba(d.activeItem?.["background-color"], menuBg);

      const rows = [];
      const check = (label, fgStr, baseBg) => {
        const fg = toRgba(fgStr, baseBg);
        const r = ratio(fg, baseBg);
        rows.push({ label, fg: fgStr, ratio: r });
        if (r !== null && r < 3.0) {
          problems.push(`${theme} · ${label}: 对比度 ${r.toFixed(2)} < 3.0 (fg=${fgStr})`);
        }
      };
      check("header 文字/header 背景", d.header?.color, headerBg);
      check("普通项文字/菜单背景", d.item?.color, menuBg);
      check("选中项文字/选中背景", d.activeItem?.color, activeBg);
      check("命令名/菜单背景", d.name?.color, menuBg);
      check("描述/菜单背景", d.desc?.color, menuBg);
      check("来源标签/菜单背景", d.source?.color, menuBg);

       
      const selDelta = ratio(activeBg, menuBg);
      rows.push({ label: "选中态表面 vs 菜单表面", ratio: selDelta });
      if (selDelta !== null && selDelta < 1.06) {
        problems.push(`${theme} · 选中态背景与菜单背景几乎同色(对比 ${selDelta.toFixed(3)})`);
      }
      measured[theme] = { rows, menuBgResolved: d.menu?.["background-color"], activeBgResolved: d.activeItem?.["background-color"] };
    }
    return { problems, measured };
  }, report.themes);

  report.problems.push(...contrast.problems);
  report.measured = contrast.measured;

  report.ok = report.problems.length === 0 && report.pageErrors.length === 0;
} catch (err) {
  report.error = String(err?.message ?? err);
} finally {
  try { await app.close(); } catch {   }
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.ok ? 0 : 1);
}

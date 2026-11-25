 






import { _electron as electron } from "playwright";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

 




const SHOTS_ENABLED = process.env.NINIDE_PROBE_SHOTS === "1";

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const userData = mkdtempSync(join(tmpdir(), "ob-r27cmp-"));
mkdirSync(join(ROOT, "tests/screenshots"), { recursive: true });

const report = { ok: false, light: null, dark: null, pageErrors: [], diff: [] };

const app = await electron.launch({
  args: [`--user-data-dir=${userData}`, ROOT],
  executablePath: join(ROOT, "node_modules", ".bin", "electron"),
  cwd: ROOT,
  timeout: 60000,
  env: { ...process.env, ELECTRON_RENDERER_URL: "", NINIDE_DEBUG_UI: "0" },
});

try {
  const page = await app.firstWindow();
  page.on("pageerror", (e) => report.pageErrors.push(String(e?.message ?? e)));
  await page.waitForLoadState("domcontentloaded", { timeout: 30000 });
  await page.waitForFunction(() => Boolean(window.api?.apiVersion === 1), undefined, { timeout: 40000 });
  await page.waitForTimeout(2500);
  await page.click("[data-testid='onboarding-wizard'] [aria-label='关闭引导']").catch(() => {});
  await page.waitForTimeout(800);

  async function setTheme(mode) {
     
     
     
     
    await page.click("button[aria-label='切换主题']").catch(() => {});
    await page.waitForTimeout(500);
    await page.evaluate((m) => {
       
       
      const menus = Array.from(document.querySelectorAll("[role=menu]"));
      for (const menu of menus) {
        const headers = Array.from(menu.querySelectorAll("*"));
        const targetHeader = headers.find((el) =>
          (el.textContent ?? "").trim() === (m === "light" ? "浅色" : "深色"),
        );
        if (!targetHeader) continue;
         
        const section = targetHeader.closest("div")?.parentElement;
        if (!section) continue;
        const card = section.querySelector("button");
        if (card) { card.click(); break; }
      }
    }, mode);
    await page.waitForTimeout(800);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
  }

  async function snapshot(label) {
     
    await clearComposer();
    await page.evaluate(() => {
      const input =
        document.querySelector(".wb-composer__input") ?? document.querySelector("textarea");
      input?.focus();
    });
    await page.waitForTimeout(300);
    await page.keyboard.type("/", { delay: 40 });
    await page.waitForTimeout(900);

    const measured = await page.evaluate(() => {
      const menu = document.querySelector(".slash-commands");
       
       
      const parse = (value) => {
        const text = String(value);
         
         
         
        const rgb = text.match(/rgba?\(([^)]+)\)/i);
        if (rgb) {
          const parts = rgb[1].split(/[,/]/).map((n) => Number.parseFloat(n.trim()));
          if (parts.length < 3 || parts.some((n) => Number.isNaN(n))) return null;
          return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
        }
        const srgb = text.match(/color\(srgb\s+([^)]+)\)/i);
        if (srgb) {
          const parts = srgb[1].split(/[\s/]+/).map((n) => Number.parseFloat(n.trim())).filter((n) => !Number.isNaN(n));
          if (parts.length < 3) return null;
          const alpha = parts.length > 3 ? parts[3] : 1;
          return { r: parts[0] * 255, g: parts[1] * 255, b: parts[2] * 255, a: alpha };
        }
        return null;
      };
      const over = (fg, bg) => {
        if (!fg) return null;
        if (fg.a >= 1) return fg;
        const base = bg ?? { r: 255, g: 255, b: 255, a: 1 };
        return {
          r: fg.r * fg.a + base.r * (1 - fg.a),
          g: fg.g * fg.a + base.g * (1 - fg.a),
          b: fg.b * fg.a + base.b * (1 - fg.a),
          a: 1,
        };
      };
      const luminance = (c) => {
        const channel = (v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
      };
      const ratio = (fgValue, bgValue, containerValue) => {
        const container = parse(containerValue);
        const bg = over(parse(bgValue), container);
        const fg = over(parse(fgValue), bg);
        if (!fg || !bg) return null;
        const l1 = luminance(fg);
        const l2 = luminance(bg);
        const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
        return Number((((hi + 0.05) / (lo + 0.05))).toFixed(2));
      };
      const pick = (el) => {
        if (!el) return null;
        const cs = getComputedStyle(el);
        return {
          background: cs.backgroundColor,
          color: cs.color,
          borderColor: cs.borderColor,
          fontSize: cs.fontSize,
        };
      };
      return {
        theme: document.documentElement.getAttribute("data-theme"),
        themeName: document.documentElement.getAttribute("data-theme-name"),
        menuFound: Boolean(menu),
        contrast: {
           
          activeName: ratio(
            getComputedStyle(menu?.querySelector(".slash-commands__name") ?? document.body).color,
            getComputedStyle(menu?.querySelector(".slash-commands__item--active") ?? document.body)
              .backgroundColor,
            getComputedStyle(menu ?? document.body).backgroundColor,
          ),
          activeDesc: ratio(
            getComputedStyle(menu?.querySelector(".slash-commands__desc") ?? document.body).color,
            getComputedStyle(menu?.querySelector(".slash-commands__item--active") ?? document.body)
              .backgroundColor,
            getComputedStyle(menu ?? document.body).backgroundColor,
          ),
          idleName: ratio(
            getComputedStyle(menu?.querySelectorAll(".slash-commands__name")?.[1] ?? document.body).color,
            "rgba(0,0,0,0)",
            getComputedStyle(menu ?? document.body).backgroundColor,
          ),
        },
        menu: pick(menu),
        header: pick(menu?.querySelector(".slash-commands__header") ?? null),
        item: pick(menu?.querySelector(".slash-commands__item") ?? null),
        itemName: pick(menu?.querySelector(".slash-commands__name") ?? null),
        itemDesc: pick(menu?.querySelector(".slash-commands__desc") ?? null),
        itemCount: menu?.querySelectorAll(".slash-commands__item").length ?? 0,
        tokens: {
          bgElevated: getComputedStyle(document.documentElement).getPropertyValue("--wb-bg-elevated").trim(),
          textStrong: getComputedStyle(document.documentElement).getPropertyValue("--wb-text-strong").trim(),
          textMedium: getComputedStyle(document.documentElement).getPropertyValue("--wb-text-medium").trim(),
          borderDefault: getComputedStyle(document.documentElement).getPropertyValue("--wb-border-default").trim(),
        },
         
         
        surfaceTokens: (() => {
          const cs = getComputedStyle(document.documentElement);
          const names = [
            "--wb-bg-primary",
            "--wb-bg-secondary",
            "--wb-bg-tertiary",
            "--wb-bg-elevated",
            "--wb-bg-hover",
            "--wb-bg-pill-active",
          ];
          const raw = Object.fromEntries(names.map((n) => [n, cs.getPropertyValue(n).trim()]));
          const probe = document.createElement("div");
          probe.style.position = "absolute";
          probe.style.visibility = "hidden";
          document.body.appendChild(probe);
          const resolved = {};
          for (const [name, value] of Object.entries(raw)) {
            probe.style.backgroundColor = "";
            if (value) probe.style.backgroundColor = `var(${name})`;
            resolved[name] = getComputedStyle(probe).backgroundColor;
          }
          probe.remove();
          return { raw, resolved };
        })(),
      };
    });
    if (SHOTS_ENABLED) await page.screenshot({ path: join(ROOT, `tests/screenshots/r27-completion-${label}.png`) });
     
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    await clearComposer();
    return measured;
  }

   



  async function snapshotMention() {
    await clearComposer();
    await page.evaluate(() => {
      const input = document.querySelector(".wb-composer__input") ?? document.querySelector("textarea");
      input?.focus();
    });
    await page.waitForTimeout(300);
    await page.keyboard.type("@", { delay: 40 });
    await page.waitForTimeout(1200);
    const measured = await page.evaluate(() => {
      const picker = document.querySelector(".mention-picker");
      const item =
        picker?.querySelector(".mention-picker__item--active") ??
        picker?.querySelector(".mention-picker__item") ??
        null;
      return {
        found: Boolean(picker),
        itemCount: picker?.querySelectorAll(".mention-picker__item").length ?? 0,
        itemBg: item ? getComputedStyle(item).backgroundColor : null,
        itemColor: item ? getComputedStyle(item).color : null,
        pickerBg: picker ? getComputedStyle(picker).backgroundColor : null,
      };
    });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    await clearComposer();
    return measured;
  }

   



  async function clearComposer() {
    await page.evaluate(() => {
      document.querySelector(".wb-composer__input")?.focus() ??
        document.querySelector("textarea")?.focus();
    });
    await page.keyboard.press("Meta+a").catch(() => {});
    await page.keyboard.press("Backspace").catch(() => {});
    await page.waitForTimeout(250);
  }

  await setTheme("light");
  report.lightMention = await snapshotMention();
  report.light = await snapshot("light");
  await setTheme("dark");
  report.darkMention = await snapshotMention();
  report.dark = await snapshot("dark");

  const fields = ["menu", "header", "item", "itemName", "itemDesc"];
  for (const field of fields) {
    const l = report.light?.[field];
    const d = report.dark?.[field];
    if (!l || !d) continue;
    report.diff.push({
      field,
      sameBackground: l.background === d.background,
      sameColor: l.color === d.color,
      light: { background: l.background, color: l.color },
      dark: { background: d.background, color: d.color },
    });
  }
  report.ok =
    report.pageErrors.length === 0 &&
    report.light?.menuFound === true &&
    report.dark?.menuFound === true;
} catch (error) {
  report.error = String(error?.message ?? error);
} finally {
  await app.close().catch(() => {});
  console.log(JSON.stringify(report, null, 2));
}

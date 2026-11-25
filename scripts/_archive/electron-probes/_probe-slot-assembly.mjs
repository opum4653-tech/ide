 










import { _electron as electron } from "playwright";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = "/Users/louloulin/appx/NinIDE";
const userData = mkdtempSync(join(tmpdir(), "ob-slot-"));
mkdirSync(join(userData, "pi-agent"), { recursive: true });

const app = await electron.launch({
  args: [`--user-data-dir=${userData}`, ROOT],
  executablePath: join(ROOT, "node_modules", "electron", "dist", "Electron.app", "Contents", "MacOS", "Electron"),
  cwd: ROOT,
  timeout: 40_000,
  env: { ...process.env, ELECTRON_RENDERER_URL: "", NINIDE_DEBUG_UI: "1" },
});

const pageErrors = [];
const page = await app.firstWindow({ timeout: 60_000 });
page.on("pageerror", (err) => pageErrors.push(String(err.message)));
await page.waitForLoadState("domcontentloaded", { timeout: 30_000 });
await page.waitForFunction(() => Boolean(window.api?.apiVersion === 1), undefined, { timeout: 30_000 });
await page.waitForTimeout(4000);
await page.setViewportSize({ width: 1600, height: 1000 });
await page.waitForTimeout(2000);

const report = await page.evaluate(() => {
  const core = window.__ob_slotcore;
  const slots = core?.snapshot?.() ?? [];
  const byName = new Map(slots.map((s) => [s.name, s]));
  const pick = (name) => byName.get(name) ?? null;
  const builtin = window.__ob_builtin_report ?? [];
  const root = document.documentElement;
  return {
    builtinTotal: builtin.length,
    builtinFailed: builtin
      .filter((r) => !r.ok)
      .map((r) => ({ pkg: r.pkg, error: r.error ?? null })),
    slotCount: core?.size?.() ?? 0,
    slots: {
      "files.tree": pick("files.tree"),
      "editor.body": pick("editor.body"),
      "shell.statusbar": pick("shell.statusbar"),
      "shell.overlay": pick("shell.overlay"),
      "onboarding.wizard": pick("onboarding.wizard"),
      "plugin.command": pick("plugin.command"),
      "notifications": pick("notifications"),
    },
    theme: {
      attr: root.getAttribute("data-theme"),
      name: root.getAttribute("data-theme-name"),
      accent: root.style.getPropertyValue("--wb-accent").trim(),
      elevated: root.style.getPropertyValue("--wb-bg-elevated").trim(),
      radiusMd: root.style.getPropertyValue("--wb-radius-md").trim(),
    },
    errorBoundary: Boolean(document.querySelector(".error-boundary")),
    hasComposer: Boolean(document.querySelector(".wb-composer")),
    hasSidebar: Boolean(document.querySelector("aside.sidebar")),
  };
});

report.pageErrors = pageErrors;
console.log(JSON.stringify(report));
await app.close();

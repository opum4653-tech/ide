 







import { _electron as electron } from "playwright";
import { mkdirSync, mkdtempSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const userData = mkdtempSync(join(tmpdir(), "ob-mk-io-"));
mkdirSync(join(userData, "pi-agent"), { recursive: true });

const app = await electron.launch({
  args: [`--user-data-dir=${userData}`, root],
  executablePath: process.env.NINIDE_ELECTRON_PATH ?? join(root, "node_modules", ".bin", "electron"),
  cwd: root, timeout: 40_000,
  env: { ...process.env, ELECTRON_RENDERER_URL: "", NINIDE_DEBUG_UI: "0" },
});
const page = await app.firstWindow();
const errors = [];
page.on("console", (m) => { if (m.type() === "error" && !/api\/events\.(mux|host)/.test(m.text())) errors.push(m.text()); });
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));

await page.waitForLoadState("domcontentloaded", { timeout: 30_000 });
await page.waitForFunction(() => Array.isArray(window.__ob_builtin_report), undefined, { timeout: 20_000 });
await page.waitForSelector(".sidebar__nav-item", { timeout: 20_000 });

 
const counts = await page.evaluate(() => {
  const core = window.__ob_slotcore;
  if (!core) return null;
  const rows = core.snapshot();
  const pick = (n) => rows.find((r) => r.name === n) ?? null;
  return {
    size: core.size(),
    sidebar: pick("sidebar"),
    conversation: pick("conversation"),
    home: pick("home"),
    overlaySearch: pick("overlay.search"),
    overlaySettings: pick("overlay.settings"),
    notifications: pick("notifications"),
    shellOverlay: pick("shell.overlay"),
  };
});

const layout = await page.evaluate(() => {
  const q = (s) => document.querySelector(s);
  return {
    appDisplay: getComputedStyle(q(".app")).display,
    appHeight: Math.round(q(".app").getBoundingClientRect().height),
    viewport: window.innerHeight,
    sidebarFooterBottom: q(".sidebar__footer") ? Math.round(q(".sidebar__footer").getBoundingClientRect().bottom) : null,
    mainScrollHeight: Math.round(q("main")?.scrollHeight ?? 0),
  };
});

 
await page.keyboard.press("Meta+k");
await page.waitForTimeout(600);
const searchOpen = await page.evaluate(() => {
  const el = document.querySelector(".conversation-search-modal, [data-search-overlay], .search-overlay");
  if (!el) return { found: false };
  const r = el.getBoundingClientRect();
  return { found: true, w: Math.round(r.width), h: Math.round(r.height), visible: r.width > 0 && r.height > 0 };
});
await page.keyboard.press("Escape");
await page.waitForTimeout(400);

 
await page.keyboard.press("Meta+,");
await page.waitForTimeout(800);
const settingsOpen = await page.evaluate(() => {
  const el = document.querySelector(".settings-modal");
  if (!el) return { found: false };
  const r = el.getBoundingClientRect();
  return { found: true, w: Math.round(r.width), h: Math.round(r.height), visible: r.width > 0 && r.height > 0 };
});
await page.keyboard.press("Escape");

console.log("=== 内核 entries ===");
console.log(JSON.stringify(counts, null, 2));
console.log("=== 布局 ===");
console.log(JSON.stringify(layout, null, 2));
console.log("=== ⌘K 搜索 ===");
console.log(JSON.stringify(searchOpen));
console.log("=== ⌘, 设置 ===");
console.log(JSON.stringify(settingsOpen));
console.log("=== errors ===");
console.log(errors.length ? errors.join("\n") : "(none)");
await app.close();

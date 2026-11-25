 
import { _electron as electron } from "playwright";
import { writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { join } from "node:path";
const root = "/Users/louloulin/appx/NinIDE";
const outDir = "/tmp/ninide-screenshots/states";
mkdirSync(outDir, { recursive: true });
const app = await electron.launch({
  executablePath: join(root, "node_modules", ".bin", "electron"),
  args: [join(root, "dist/main/index.js")],
  cwd: root,
});
const page = await app.firstWindow();
await page.waitForLoadState("domcontentloaded");
await page.waitForTimeout(2500);

 
await page.screenshot({ path: join(outDir, "state-A-populated.png") });
const populated = await page.evaluate(() => {
  return {
    title: document.title,
    msgCount: document.querySelectorAll(".msg").length,
    visibleClassNames: Array.from(new Set(Array.from(document.querySelectorAll("[class]")).map(e => e.className).filter(c => typeof c === "string" && c && c.length < 50).slice(0, 50))),
  };
});
console.log("STATE A (populated):", JSON.stringify(populated, null, 2));

 
 
const sidebarTopBtns = await page.$$eval(".sidebar__header button, .sidebar__header [role=button], .sidebar__header a, .sidebar__header svg", els => els.map(el => ({
  tag: el.tagName, cls: (el.className?.baseVal || el.className || "").toString().slice(0,40),
  title: el.getAttribute("title") || "",
  aria: el.getAttribute("aria-label") || "",
})));
console.log("sidebar header interactive:", JSON.stringify(sidebarTopBtns, null, 2));

 
const homeR = await page.$$eval("[class*='home__scene'], [class*='home__'], [class*='scene']", els => els.length);
console.log("home scene elements:", homeR);

 
 
const hasStoreHook = await page.evaluate(() => !!window.__NINIDE__ || !!window.__store || !!window.useSessionStore);
console.log("has store hook:", hasStoreHook);

 
const topbar = page.locator(".app__topbar, [class*='topbar']").first();
try { await topbar.screenshot({ path: join(outDir, "zoom-topbar.png") }); } catch {}
const chatView = page.locator(".chatview, [class*='chatview']").first();
try { await chatView.screenshot({ path: join(outDir, "zoom-chatview.png") }); } catch {}
const composer = page.locator(".composer, [class*='composer']").first();
try { await composer.screenshot({ path: join(outDir, "zoom-composer.png") }); } catch {}

await app.close();

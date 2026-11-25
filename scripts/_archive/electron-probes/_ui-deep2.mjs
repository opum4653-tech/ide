 
import { _electron as electron } from "playwright";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const root = "/Users/louloulin/appx/NinIDE";
const outDir = "/tmp/ninide-screenshots/deep2";
mkdirSync(outDir, { recursive: true });

const app = await electron.launch({
  executablePath: join(root, "node_modules", ".bin", "electron"),
  args: [join(root, "dist/main/index.js")],
  cwd: root,
});
const page = await app.firstWindow();
await page.waitForLoadState("domcontentloaded");
await page.waitForTimeout(2500);

const findings = [];
const log = (label, info) => { findings.push({ label, ...info }); console.log("•", label, JSON.stringify(info)); };

 
const tb1 = page.locator(".app__topbar button, [class*='topbar'] button").first();
try {
  const before = await tb1.evaluate(el => ({ bg: getComputedStyle(el).backgroundColor, color: getComputedStyle(el).color }));
  const box = await tb1.boundingBox();
  await page.mouse.move(box.x + box.width/2, box.y + box.height/2);
  await page.waitForTimeout(200);
  const after = await tb1.evaluate(el => ({ bg: getComputedStyle(el).backgroundColor, color: getComputedStyle(el).color, shadow: getComputedStyle(el).boxShadow?.slice(0,60) }));
  log("topbar btn hover", { before, after });
} catch (e) { log("topbar btn hover", { error: e.message }); }

 
await page.evaluate(() => {
  const w = window;
   
   
});

 
const codeBlocks = await page.$$eval("pre code, .codeblock, [class*='codeblock']", (els) =>
  els.slice(0, 5).map(el => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return {
      box: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      bg: cs.backgroundColor, color: cs.color, font: cs.fontFamily?.split(",")[0], size: cs.fontSize,
      borderRadius: cs.borderRadius, border: cs.borderColor,
    };
  })
);
log("code blocks", { count: codeBlocks.length, items: codeBlocks });

 
const bubbles = await page.$$eval(".msg, .message, [class*='msg-wrap']", (els) =>
  els.slice(0, 6).map(el => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return {
      cls: el.className.slice(0,60),
      role: el.getAttribute("data-role") || el.className.match(/user|assistant|system/)?.[0] || "?",
      box: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      bg: cs.backgroundColor, color: cs.color, radius: cs.borderRadius,
    };
  })
);
log("message bubbles", { count: bubbles.length, items: bubbles });

 
const sidebarFooter = await page.$$eval(".sidebar__footer button, [class*='sidebar__footer'] button", els =>
  els.slice(0,8).map(el => ({
    title: el.getAttribute("title") || el.getAttribute("aria-label") || el.textContent?.trim().slice(0,20),
    cls: el.className.slice(0,60),
    visible: el.getBoundingClientRect().width > 0,
  }))
);
log("sidebar footer buttons", { count: sidebarFooter.length, items: sidebarFooter });

 
const welcomeDOM = await page.$$eval(".chatview__welcome, [class*='chatview__welcome'], [class*='empty-state']", els =>
  els.length
);
log("welcome DOM exists", { count: welcomeDOM });

 
try {
  const newBtn = page.locator("[class*='new-chat'], [class*='newChat'], button[title*='新对话'], button[title*='New']").first();
  if (await newBtn.count()) {
    await newBtn.click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: join(outDir, "welcome.png") });
    const welcome = await page.$$eval(".chatview__welcome, [class*='welcome'], [class*='empty']", els =>
      els.slice(0,5).map(el => {
        const r = el.getBoundingClientRect();
        return { cls: el.className.slice(0,80), box: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }, text: el.textContent?.trim().slice(0,80) };
      })
    );
    log("welcome content", { items: welcome });
  } else {
    log("welcome content", { skip: "new-chat btn not found" });
  }
} catch (e) { log("welcome content", { error: e.message }); }

 
await page.screenshot({ path: join(outDir, "00-overview.png"), fullPage: false });

writeFileSync(join(outDir, "findings.json"), JSON.stringify(findings, null, 2));
await app.close();

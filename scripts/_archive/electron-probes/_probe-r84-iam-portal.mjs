 














import { _electron as electron } from "playwright";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const userData = mkdtempSync(join(tmpdir(), "ob-r84-iam-"));
mkdirSync(join(userData, "pi-agent"), { recursive: true });

const report = { ok: true, assertions: {}, problems: [] };
const app = await electron.launch({
  args: [`--user-data-dir=${userData}`, ROOT],
  executablePath: join(ROOT, "node_modules", ".bin", "electron"),
  timeout: 30_000,
});
const page = await app.firstWindow({ timeout: 30_000 });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e.message).slice(0, 200)));

await page.waitForTimeout(13_000);
 
await page.evaluate(() => {
  window.localStorage.setItem("ninide.onboarding.state", JSON.stringify({
    version: 1, status: "done", index: 2,
    steps: [{ id: "welcome", status: "done" }, { id: "first-task", status: "done" }, { id: "done", status: "done" }],
    startedAt: Date.now(), updatedAt: Date.now(), completedAt: Date.now(),
  }));
  window.localStorage.setItem("ninide.tour.state", "seen");
});
await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForFunction(() => Boolean(window.api?.apiVersion === 1), undefined, { timeout: 40_000 });

await page.waitForTimeout(3000);

const addBtn = page.locator(".wb-composer__add").first();
report.composerFound = await addBtn.count() > 0;
if (!report.composerFound) {
  report.problems.push("找不到 composer 的「+」按钮(.wb-composer__add)");
} else {
   
  await addBtn.click();
  await page.waitForTimeout(500);

  report.assertions.popoverOpen = await page.evaluate(() => {
    const pop = document.querySelector(".iam-popover");
    return !!pop;
  });
  if (!report.assertions.popoverOpen) report.problems.push("点击「+」没有弹出 .iam-popover");

  report.assertions.portaledToBody = await page.evaluate(() => {
    const pop = document.querySelector(".iam-popover");
    return pop ? pop.parentElement === document.body : false;
  });
  if (!report.assertions.portaledToBody) {
    report.problems.push("浮层没有 portal 到 document.body(仍会被 .wb-composer 的 overflow:hidden 裁切)");
  }

  report.assertions.geometry = await page.evaluate(() => {
    const pop = document.querySelector(".iam-popover");
    if (!pop) return null;
    const r = pop.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
     
     
     
     
     
    const containingBlockTrap = [];
    const TRAPPING = ["transform", "filter", "perspective", "willChange", "contain", "backdropFilter"];
    for (let el = pop.parentElement; el && el !== document.documentElement; el = el.parentElement) {
      const cs = getComputedStyle(el);
      const hit = TRAPPING.filter((prop) => {
        const v = cs[prop];
        return v && v !== "none" && v !== "auto" && v !== "normal";
      });
      if (hit.length) {
        containingBlockTrap.push({ tag: el.tagName, cls: String(el.className).slice(0, 60), props: hit.map((p) => `${p}=${cs[p]}`) });
      }
    }
     
     
     
     
    const INSET = 16;
    const pts = [
      [r.left + INSET, r.top + INSET], [r.right - INSET, r.top + INSET],
      [r.left + INSET, r.bottom - INSET], [r.right - INSET, r.bottom - INSET],
      [r.left + r.width / 2, r.top + r.height / 2],
    ].map(([x, y]) => {
      const hit = document.elementFromPoint(Math.round(x), Math.round(y));
      return {
        x: Math.round(x), y: Math.round(y),
        hit: hit ? (hit.tagName + "." + String(hit.className).slice(0, 40)) : null,
        inside: !!hit && (pop === hit || pop.contains(hit)),
      };
    });
    return {
      rect: { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) },
      viewport: { vw, vh },
      fullyInsideViewport: r.left >= 0 && r.top >= 0 && r.right <= vw + 0.5 && r.bottom <= vh + 0.5,
      containingBlockTrap,
      probePoints: pts,
      allProbePointsInside: pts.every((p) => p.inside),
      hitAtCenter: pts[4].hit,
    };
  });
  const g = report.assertions.geometry;
  if (g && !g.fullyInsideViewport) report.problems.push(`浮层超出视口被裁:${JSON.stringify(g.rect)} vs ${JSON.stringify(g.viewport)}`);
  if (g && g.containingBlockTrap.length > 0) report.problems.push(`浮层祖先新建了 containing block(会把 fixed 拽回裁剪上下文):${JSON.stringify(g.containingBlockTrap)}`);
  if (g && !g.allProbePointsInside) report.problems.push(`浮层有区域被裁掉或被遮挡:${JSON.stringify(g.probePoints.filter((p) => !p.inside))}`);

   
   
  const toolsRow = page.locator(".iam-item", { hasText: "工具" }).first();
  if (await toolsRow.count() > 0) {
    const box = await toolsRow.boundingBox();
    if (box) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 8 });
      await page.waitForTimeout(900);
    }
    report.assertions.submenu = await page.evaluate(() => {
      const sub = document.querySelector(".iam-submenu");
      if (!sub) return null;
      const r = sub.getBoundingClientRect();
      return {
        present: true,
        portaled: sub.parentElement === document.body,
        rect: { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom) },
        fullyInsideViewport: r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth + 0.5 && r.bottom <= window.innerHeight + 0.5,
        rightOfPopover: (() => {
          const pop = document.querySelector(".iam-popover");
          return pop ? r.left >= pop.getBoundingClientRect().right - 2 : null;
        })(),
      };
    });
    const s = report.assertions.submenu;
    if (!s?.present) report.problems.push("hover「工具」没有弹出二级菜单");
    else {
      if (!s.portaled) report.problems.push("二级菜单没有 portal 到 body");
      if (!s.fullyInsideViewport) report.problems.push(`二级菜单超出视口:${JSON.stringify(s.rect)}`);
    }
  } else {
    report.problems.push("菜单里找不到「工具」行");
  }
}

report.pageErrors = errors;
report.ok = report.problems.length === 0;
console.log(JSON.stringify(report, null, 2));
await app.close();
process.exit(report.ok ? 0 : 1);

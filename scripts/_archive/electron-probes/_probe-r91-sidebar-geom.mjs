 




















import { _electron as electron } from "playwright";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const userData = mkdtempSync(join(tmpdir(), "ob-r91-geom-"));
mkdirSync(join(userData, "pi-agent"), { recursive: true });
const agentDir = mkdtempSync(join(tmpdir(), "ob-r91-geom-agent-"));

 

const TITLES = [
  "通过 pi 查看 current_working_directory 的完整测试用例与边界条件",
  "给 NinIDE 做一套不依赖外部数据目录的内置专家包",
  "supercalifragilisticexpialidocious_without_any_breakable_spaces_at_all",
  "Next.js 优化",
  "帮我找人",
  "你是哪个模型",
  "写一个斐波那契",
  "解释一下量子计算",
  "为什么每次都弹出引导,引导过了就不需要弹出,需要存储这个状态",
  "使用中文说明目前完成进度百分比,并说明后续计划",
  "New Chat",
  "New Chat",
];

const report = { steps: [], ok: false, pageErrors: [], geometry: null };
const step = (name, ok, detail) => report.steps.push({ step: name, ok: Boolean(ok), detail });

const app = await electron.launch({
  args: [`--user-data-dir=${userData}`, ROOT],
  executablePath: join(ROOT, "node_modules", ".bin", "electron"),
  cwd: ROOT, timeout: 60_000,
  env: { ...process.env, ELECTRON_RENDERER_URL: "", NINIDE_DEBUG_UI: "0", NINIDE_AGENT_DIR: agentDir },
});

try {
  const page = await app.firstWindow();
  await page.waitForLoadState("domcontentloaded");
  page.on("pageerror", (e) => report.pageErrors.push(String(e).slice(0, 200)));
   
  await page.setViewportSize({ width: 1252, height: 796 });
  await page.waitForTimeout(2500);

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
  await page.waitForTimeout(2500);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);

   
  const seeded = await page.evaluate(async (titles) => {
    const api = window.api;
    const created = [];
    const errors = [];
     
     
    let cwd = "";
    for (const title of titles) {
      try {
        const session = await api.invoke("agent:new-session", cwd ? { cwd } : {});
        const sessionId = session?.sessionId ?? session?.id;
        if (!sessionId) { errors.push(`no sessionId for "${title.slice(0, 12)}"`); continue; }
        if (!cwd && typeof session?.cwd === "string") cwd = session.cwd;
        await api.invoke("sessions:rename", { sessionId, title, cwd });
        created.push(sessionId);
      } catch (error) {
        errors.push(`${String(error).slice(0, 70)}`);
      }
    }
    return { created: created.length, errors: errors.slice(0, 3) };
  }, TITLES);
  report.seeded = seeded;
  step("通过 IPC 种下多会话", seeded.created >= 4, JSON.stringify(seeded));
  await page.waitForTimeout(1200);

   
  const geometry = await page.evaluate(() => {
    const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }; };
    const rows = Array.from(document.querySelectorAll(".sidebar__conv"));
    const titles = Array.from(document.querySelectorAll(".sidebar__conv-title"));
    const scroll = document.querySelector(".sidebar__scroll");
    const footer = document.querySelector(".sidebar__footer");
    const user = document.querySelector(".sidebar__user");
    const lineHeight = titles[0] ? parseFloat(getComputedStyle(titles[0]).lineHeight || "0") : 0;
    return {
      rowCount: rows.length,
      rowHeights: [...new Set(rows.map((r) => Math.round(r.getBoundingClientRect().height)))].sort((a, b) => a - b),
      rowWidths: [...new Set(rows.map((r) => Math.round(r.getBoundingClientRect().width)))].sort((a, b) => a - b),
      titleLineHeight: lineHeight,
       
       
       
      wrappedTitles: titles
        .filter((t) => t.getBoundingClientRect().height > lineHeight + 3)
        .map((t) => ({ text: (t.textContent || "").trim().slice(0, 28), h: Math.round(t.getBoundingClientRect().height), lineHeight })),
      scroll: rect(scroll),
      footer: rect(footer),
      user: rect(user),
       
      rowsOverflowRight: rows.filter((r) => r.scrollWidth > r.clientWidth + 1).length,
      accountMenuOpens: null,
    };
  });

   
  let menuOpened = false;
  try {
    await page.locator(".sidebar__user").first().click({ timeout: 4000 });
    await page.waitForTimeout(400);
    menuOpened = await page.evaluate(() => Boolean(document.querySelector(".sidebar__account-menu, .sidebar__account-menu--portal")));
    await page.keyboard.press("Escape");
  } catch {   }
  geometry.accountMenuOpens = menuOpened;
  report.geometry = geometry;

  const heights = geometry.rowHeights;
  step("侧栏真的渲染出多条会话", geometry.rowCount >= 4, `rowCount=${geometry.rowCount}`);
  step("所有会话行等高(30px),无折行", heights.length === 1 && heights[0] === 30, `rowHeights=[${heights.join(",")}]`);
  step("折行标题为 0", geometry.wrappedTitles.length === 0, JSON.stringify(geometry.wrappedTitles));
  step("会话行宽度一致", geometry.rowWidths.length === 1, `rowWidths=[${geometry.rowWidths.join(",")}]`);
  step(
    "footer 与滚动区不重叠",
    Boolean(geometry.footer && geometry.scroll) && geometry.footer.top >= geometry.scroll.bottom - 1,
    `footer.top=${geometry.footer?.top} scroll.bottom=${geometry.scroll?.bottom}`,
  );
  step("左下角账户入口可见", Boolean(geometry.user && geometry.user.h > 0), JSON.stringify(geometry.user));
  step("点击左下角弹出账户菜单", menuOpened === true, `menuOpened=${menuOpened}`);

  if (process.env.NINIDE_PROBE_SHOTS === "1") {
    await page.screenshot({ path: "/tmp/r91-sidebar-geom.png" });
  }
} finally {
  await app.close();
}

report.ok = report.pageErrors.length === 0 && report.steps.every((s) => s.ok);
console.log(JSON.stringify(report, null, 2));
process.exit(report.ok ? 0 : 1);

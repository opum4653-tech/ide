 



















import { _electron as electron } from "playwright";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const report = { steps: [], pageErrors: [] };
const step = (name, ok, detail) => report.steps.push({ step: name, ok: Boolean(ok), detail });

const userData = mkdtempSync(join(tmpdir(), "ob-r97-sidebar-"));
const agentDir = mkdtempSync(join(tmpdir(), "ob-r97-agent-"));

async function boot(presetWidth) {
  const app = await electron.launch({
    args: [`--user-data-dir=${userData}`, root],
    executablePath: join(root, "node_modules", ".bin", "electron"),
    cwd: root,
    timeout: 60_000,
    env: {
      ...process.env,
      ELECTRON_RENDERER_URL: "",
      NINIDE_DEBUG_UI: "0",
      NINIDE_AGENT_DIR: agentDir,
       
      ...(presetWidth !== undefined ? { OB_PROBE_PRESET_SIDEBAR_WIDTH: String(presetWidth) } : {}),
    },
  });
  const page = await app.firstWindow();
  await page.waitForLoadState("domcontentloaded");
  page.on("pageerror", (e) => report.pageErrors.push(String(e).slice(0, 200)));
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.waitForFunction(() => Boolean(window.api?.apiVersion === 1), undefined, { timeout: 45_000 });
   
  await page.evaluate(() => {
    window.localStorage.setItem("ninide.onboarding.state", JSON.stringify({
      version: 1, status: "done", index: 2,
      steps: [{ id: "welcome", status: "done" }, { id: "first-task", status: "done" }, { id: "done", status: "done" }],
      startedAt: Date.now(), updatedAt: Date.now(), completedAt: Date.now(),
    }));
    window.localStorage.setItem("ninide.tour.state", "seen");
     
    const preset = process.env.OB_PROBE_PRESET_SIDEBAR_WIDTH;
    if (preset) window.localStorage.setItem("ninide.sidebar.width", preset);
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(window.api?.apiVersion === 1), undefined, { timeout: 45_000 });
  await page.waitForTimeout(1500);
  return { app, page };
}

try {
   
  let { app, page } = await boot(undefined);
  const sidebar1 = await page.evaluate(() => {
    const el = document.querySelector(".app__sidebar-shell");
    if (!el) return null;
    const style = el.getAttribute("style") ?? "";
    const edge = el.getAttribute("data-resizable-edge");
    const handle = el.querySelector('[role="separator"]');
    const rect = handle?.getBoundingClientRect();
    return {
      edge,
      widthStyle: style,
      hasHandle: Boolean(handle),
      handleWidth: rect?.width ?? 0,
      handleZ: handle ? Number(getComputedStyle(handle).zIndex) || 0 : 0,
      wrapperDisplay: getComputedStyle(el).display,
      wrapperFlex: getComputedStyle(el).flex,
    };
  });
  report.firstBoot = sidebar1;
  step(".app__sidebar-shell 渲染且带 data-resizable-edge=right",
    sidebar1 && sidebar1.edge === "right",
    sidebar1 ? `edge=${sidebar1.edge}` : "missing",
  );
  step("Resizable 把手存在", sidebar1?.hasHandle === true, sidebar1 ? `width=${sidebar1.handleWidth}px z=${sidebar1.handleZ}` : null);
  step("把手 z-index 高于 20(不被 .sidebar 盖住)",
    typeof sidebar1?.handleZ === "number" && sidebar1.handleZ >= 30,
    `z=${sidebar1?.handleZ}`,
  );
  step("wrapper 有 style.width(Resizable 渲染了 inline width)",
    Boolean(sidebar1?.widthStyle) && /\d+px/.test(sidebar1.widthStyle),
    sidebar1?.widthStyle,
  );
  step("wrapper 是 flex container(flex: none)",
    sidebar1?.wrapperDisplay === "flex" && sidebar1?.wrapperFlex?.startsWith("0"),
    `display=${sidebar1?.wrapperDisplay} flex=${sidebar1?.wrapperFlex}`,
  );

   
  await page.evaluate(() => {
    window.localStorage.setItem("ninide.sidebar.width", "480");
  });
  await app.close();

  ({ app, page } = await boot(undefined));
  const sidebar2 = await page.evaluate(() => {
    const el = document.querySelector(".app__sidebar-shell");
    const widthMatch = el?.getAttribute("style")?.match(/width:\s*(\d+)px/);
    return {
      width: widthMatch ? Number(widthMatch[1]) : null,
      stored: window.localStorage.getItem("ninide.sidebar.width"),
    };
  });
  report.persistedWidth = sidebar2;
  step("localStorage 写入 480 → 重启后 wrapper 读回 480",
    sidebar2?.width === 480 && sidebar2?.stored === "480",
    `width=${sidebar2?.width} stored=${sidebar2?.stored}`,
  );

   
  await page.evaluate(() => {
    window.localStorage.setItem("ninide.sidebar.width", "600");
  });
  await app.close();

  ({ app, page } = await boot(undefined));
  const sidebar3 = await page.evaluate(() => {
    const el = document.querySelector(".app__sidebar-shell");
    const widthMatch = el?.getAttribute("style")?.match(/width:\s*(\d+)px/);
    return {
      width: widthMatch ? Number(widthMatch[1]) : null,
      stored: window.localStorage.getItem("ninide.sidebar.width"),
    };
  });
  report.clampHigh = sidebar3;
  step("clamp 上限 480:写 600 后 Resizable 收回边界",
    sidebar3?.width === 480,
    `width=${sidebar3?.width} (期望 480)`,
  );

   
  await page.evaluate(() => {
    window.localStorage.setItem("ninide.sidebar.width", "100");
  });
  await app.close();

  ({ app, page } = await boot(undefined));
  const sidebar4 = await page.evaluate(() => {
    const el = document.querySelector(".app__sidebar-shell");
    const widthMatch = el?.getAttribute("style")?.match(/width:\s*(\d+)px/);
    return {
      width: widthMatch ? Number(widthMatch[1]) : null,
      stored: window.localStorage.getItem("ninide.sidebar.width"),
    };
  });
  report.clampLow = sidebar4;
  step("clamp 下限 260:写 100 后 Resizable 收回边界",
    sidebar4?.width === 260,
    `width=${sidebar4?.width} (期望 260)`,
  );

  step("无渲染异常", report.pageErrors.length === 0, JSON.stringify(report.pageErrors));
  await app.close().catch(() => {});
} catch (error) {
  step("探针执行未抛错", false, String(error).slice(0, 400));
}

report.ok = report.steps.every((s) => s.ok);
console.log(JSON.stringify(report, null, 2));
process.exit(report.ok ? 0 : 1);

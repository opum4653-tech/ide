 





















import { _electron as electron } from "playwright";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const report = { steps: [], pageErrors: [] };
const step = (name, ok, detail) => report.steps.push({ step: name, ok: Boolean(ok), detail });

const userData = mkdtempSync(join(tmpdir(), "ob-r95-tok-"));
const agentDir = mkdtempSync(join(tmpdir(), "ob-r95-tok-agent-"));
mkdirSync(join(agentDir, "agents"), { recursive: true });

 





 







const TOKEN_PROBES = [
  { token: "--wb-text-primary", prop: "color" },
  { token: "--wb-text-secondary", prop: "color" },
  { token: "--wb-text-disabled", prop: "color" },
  { token: "--wb-text-low", prop: "color" },
  { token: "--wb-bg-primary", prop: "backgroundColor" },
  { token: "--wb-bg-surface", prop: "backgroundColor" },
  { token: "--wb-status-success-soft", prop: "backgroundColor" },
  { token: "--wb-radius", prop: "borderRadius" },
];

const PROBE_FN = `(probes) => {
  const cs = getComputedStyle(document.documentElement);
  const read = Object.fromEntries(probes.map((p) => [p.token, cs.getPropertyValue(p.token).trim()]));

  // 游离元素:继承 :root 的变量,但不参与布局,也不会被业务选择器命中。
  //
  // all:initial 先把继承链切断,否则某个属性"解析失败回落"与"解析成功但恰好
  // 等于继承值"无法区分。注意 all 不重置自定义属性,所以 :root 上的令牌仍然
  // 会被这个元素继承 —— 这正是我们要测的。
  // cssText 里 all 必须放最前:它会重置后面声明过的 position/visibility。
  const probe = document.createElement("div");
  probe.style.cssText = "all:initial;position:absolute;visibility:hidden;pointer-events:none;top:-9999px";
  document.body.appendChild(probe);

  // 主信号:用「自定义属性替换」直接问浏览器"这个令牌有没有值"。
  //   --ob-probe-result: var(<token>, <SENTINEL>)
  // 令牌存在 -> getPropertyValue 返回替换后的值;
  // 令牌不存在(或它自己被解析成 guaranteed-invalid)-> 返回 SENTINEL 或空串。
  //
  // 这比"把 var(--token) 赋给某个属性再看计算值变没变"精确:
  //   - 不需要为每个令牌挑一个合法属性(--wb-radius 赋给 color 必然无效)
  //   - 令牌恰好解析成该属性的 initial 值时不会误报失败
  const SENTINEL = "__ob_token_missing__";
  const resolved = {};
  for (const { token, prop } of probes) {
    probe.style.setProperty("--ob-probe-result", "var(" + token + ", " + SENTINEL + ")");
    const substituted = getComputedStyle(probe).getPropertyValue("--ob-probe-result").trim();

    // 辅助信号:按令牌真实用途赋值,记录计算值是否偏离 all:initial 基线。
    probe.style[prop] = "";
    const before = getComputedStyle(probe)[prop];
    probe.style[prop] = "var(" + token + ")";
    const after = getComputedStyle(probe)[prop];

    resolved[token] = {
      prop,
      substituted,
      // 令牌真的解析出了值(不是兜底 sentinel,也不是空)。
      resolved: substituted !== "" && substituted !== SENTINEL,
      before,
      after,
      propDiffers: after !== before,
      inline: probe.style[prop],
    };
  }
  probe.remove();
  return {
    dataTheme: document.documentElement.getAttribute("data-theme"),
    dataThemeName: document.documentElement.getAttribute("data-theme-name"),
    read,
    resolved,
  };
}`;

const app = await electron.launch({
  args: [`--user-data-dir=${userData}`, root],
  executablePath: join(root, "node_modules", ".bin", "electron"),
  cwd: root,
  timeout: 60000,
  env: { ...process.env, ELECTRON_RENDERER_URL: "", NINIDE_DEBUG_UI: "0", NINIDE_AGENT_DIR: agentDir },
});

try {
  const page = await app.firstWindow();
  await page.waitForLoadState("domcontentloaded");
  page.on("pageerror", (e) => report.pageErrors.push(String(e).slice(0, 200)));
  await page.evaluate(() => {
    window.localStorage.setItem("ninide.onboarding.state", JSON.stringify({
      version: 1, status: "done", index: 2,
      steps: [{ id: "welcome", status: "done" }, { id: "first-task", status: "done" }, { id: "done", status: "done" }],
      startedAt: Date.now(), updatedAt: Date.now(), completedAt: Date.now(),
    }));
    window.localStorage.setItem("ninide.tour.state", "seen");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(window.api?.apiVersion === 1), undefined, { timeout: 45000 });
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.waitForTimeout(3000);

   
  await page.evaluate(() => {
    const root = document.documentElement;
    root.setAttribute("data-theme", "light");
    root.setAttribute("data-theme-name", "white");
  });
  await page.waitForTimeout(600);
  report.light = await page.evaluate(`(${PROBE_FN})(${JSON.stringify(TOKEN_PROBES)})`);

   
  await page.evaluate(() => {
    const root = document.documentElement;
    root.setAttribute("data-theme", "dark");
    root.setAttribute("data-theme-name", "black");
  });
  await page.waitForTimeout(600);
  report.dark = await page.evaluate(`(${PROBE_FN})(${JSON.stringify(TOKEN_PROBES)})`);

   
   
   
   
   
   
  const missing = [];
  const unresolved = [];
  for (const { token } of TOKEN_PROBES) {
    const lightRaw = report.light.read[token];
    const darkRaw = report.dark.read[token];
    if (!lightRaw || !darkRaw) missing.push(token);
    if (!report.light.resolved[token].resolved || !report.dark.resolved[token].resolved) unresolved.push(token);
  }
  step("全部关键令牌在浅色/深色下都有定义", missing.length === 0, `missing=${JSON.stringify(missing)}`);
  step(
    "全部关键令牌的 var() 都能被解析并生效(声明未被丢弃)",
    unresolved.length === 0,
    `unresolved=${JSON.stringify(unresolved)}\n` +
      JSON.stringify({ light: report.light.resolved, dark: report.dark.resolved }, null, 2),
  );

   
   
   
   
  step(
    "浅色/深色下 --wb-bg-primary 不同",
    report.light.read["--wb-bg-primary"] !== report.dark.read["--wb-bg-primary"],
    `${report.light.read["--wb-bg-primary"]} vs ${report.dark.read["--wb-bg-primary"]}`,
  );
  step(
    "浅色/深色下 --wb-text-secondary 不同",
    report.light.read["--wb-text-secondary"] !== report.dark.read["--wb-text-secondary"],
    `${report.light.read["--wb-text-secondary"]} vs ${report.dark.read["--wb-text-secondary"]}`,
  );

  step("无渲染异常", report.pageErrors.length === 0, JSON.stringify(report.pageErrors));
} catch (error) {
  step("探针执行未抛错", false, String(error).slice(0, 400));
} finally {
  await app.close().catch(() => {});
}

report.ok = report.steps.every((s) => s.ok);
console.log(JSON.stringify(report, null, 2));
process.exit(report.ok ? 0 : 1);

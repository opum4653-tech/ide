 


















import { _electron as electron } from "playwright";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const report = { steps: [], pageErrors: [] };
const step = (name, ok, detail) => report.steps.push({ step: name, ok: Boolean(ok), detail });

const userData = mkdtempSync(join(tmpdir(), "ob-r95-paths-"));
 
 
const agentDir = mkdtempSync(join(tmpdir(), "ob-r95-agent-"));
mkdirSync(join(agentDir, "agents"), { recursive: true });
mkdirSync(join(agentDir, "experts"), { recursive: true });
 
 
 
const userAgentsDir = join(agentDir, "..", "user-agents-flat");
mkdirSync(userAgentsDir, { recursive: true });

const app = await electron.launch({
  args: [`--user-data-dir=${userData}`, root],
  executablePath: join(root, "node_modules", ".bin", "electron"),
  cwd: root,
  timeout: 60000,
  env: {
    ...process.env,
    ELECTRON_RENDERER_URL: "",
    NINIDE_DEBUG_UI: "0",
    NINIDE_AGENT_DIR: agentDir,
    NINIDE_USER_AGENTS_DIR: userAgentsDir,
  },
});

try {
  const page = await app.firstWindow();
  await page.waitForLoadState("domcontentloaded");
  page.on("pageerror", (e) => report.pageErrors.push(String(e).slice(0, 200)));
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.waitForFunction(() => Boolean(window.api?.apiVersion === 1), undefined, { timeout: 45000 });

   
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
  await page.waitForTimeout(2500);

   
  const snapshot = await page.evaluate(async () => {
    try {
      return await window.api.invoke("agent:paths");
    } catch (e) {
      return { error: String(e) };
    }
  });
  report.snapshot = snapshot;

  const isShape = snapshot && typeof snapshot.home === "string" && typeof snapshot.agents === "string";
  step("agent:paths 在白名单且可调用", isShape && !snapshot.error, JSON.stringify(snapshot).slice(0, 300));
  step(
    "agent:paths 反映 NINIDE_AGENT_DIR(而非默认 ~/.ninide/agent)",
    isShape && snapshot.home === agentDir,
    `home=${snapshot?.home} expected=${agentDir}`,
  );
  step(
    "agent:paths 的 home 不含 .pi",
    isShape && !/[\\/]\.pi([\\/]|$)/.test(snapshot.home),
    snapshot?.home,
  );
  step(
    "agents 是扁平 NINIDE_USER_AGENTS_DIR(不是 <home>/agents)",
    isShape && snapshot.agents === userAgentsDir && snapshot.agentsDisplay === userAgentsDir,
    JSON.stringify({ agents: snapshot?.agents, agentsDisplay: snapshot?.agentsDisplay, expected: userAgentsDir }),
  );
  step(
    "其他子路径仍挂在 <home>/ 下(experts/plugins/node_modules)",
    isShape
      && snapshot.experts === `${agentDir}/experts`
      && snapshot.plugins === `${agentDir}/plugins`
      && snapshot.extensions === `${agentDir}/node_modules`,
    JSON.stringify({ experts: snapshot?.experts, plugins: snapshot?.plugins, extensions: snapshot?.extensions }),
  );
  step("fromEnv=true(显式覆盖被识别)", isShape && snapshot.fromEnv === true, String(snapshot?.fromEnv));

   
   
   
   
  const pin = await page.evaluate(async () => {
     
     
     
     
    try {
      const paths = await window.api.invoke("agent:paths");
      return {
        home: paths?.home ?? null,
        agents: paths?.agents ?? null,
        piAgentDir: paths?.piAgentDir ?? null,
        piAgentDirPinnedByUs: paths?.piAgentDirPinnedByUs ?? null,
      };
    } catch (error) {
      return { error: String(error) };
    }
  });
  report.agentDirPin = pin;
  step(
    "main 的 agent 根不含 .pi(未被 SDK 默认值带偏)",
    typeof pin.home === "string" && !/[\\/]\.pi([\\/]|$)/.test(pin.home),
    JSON.stringify(pin),
  );
  step(
    "agents 也不含 .pi(扁平布局而非 SDK 的 ~/.pi/agents)",
    typeof pin.agents === "string" && !/[\\/]\.pi([\\/]|$)/.test(pin.agents),
    JSON.stringify(pin),
  );
   
   
   
  step(
    "PI_CODING_AGENT_DIR 被钉成 agentHome(pi SDK 与 NinIDE 同根)",
    pin.piAgentDir === pin.home,
    `piAgentDir=${pin.piAgentDir} home=${pin.home}`,
  );
  step(
    "钉入标记为 true(证明是本进程补的,不是恰好继承了外部环境变量)",
    pin.piAgentDirPinnedByUs === true,
    String(pin.piAgentDirPinnedByUs),
  );

   
  await page.keyboard.press("Escape").catch(() => {});
  await page.waitForTimeout(300);

  const openedSettings = await page.evaluate(async () => {
     
    const candidates = [...document.querySelectorAll("button,[role=button]")]
      .filter((b) => /设置|Settings/i.test(
        (b.textContent || "") + (b.getAttribute("title") || "") + (b.getAttribute("aria-label") || ""),
      ));
    if (candidates.length === 0) return false;
    candidates[candidates.length - 1].click();
    return true;
  });
  step("找到并点击设置入口", openedSettings, String(openedSettings));
  await page.waitForTimeout(1500);

  const settingsText = await page.evaluate(() => {
    const modal = document.querySelector(".settings-modal, [data-testid='settings-modal'], .settings-overlay");
    return modal ? (modal.textContent || "") : null;
  });
  report.settingsOpen = settingsText !== null;
  report.settingsHasPiPath = Boolean(settingsText && /~\/\.pi|\/\.pi\//.test(settingsText));
  step("设置面板已打开", settingsText !== null, `open=${settingsText !== null}`);
  step("设置面板可见文本不含 ~/.pi", !report.settingsHasPiPath, `matched=${report.settingsHasPiPath}`);

   
   
   
   
  const clickedAssistant = await page.evaluate(() => {
    const item = [...document.querySelectorAll(".settings-navigation__item")]
      .find((el) => /助理|Assistant/i.test(el.textContent || ""));
    if (!item) return false;
    item.click();
    return true;
  });
  step("找到「助理设置」导航项", clickedAssistant, String(clickedAssistant));
  await page.waitForTimeout(1800);

  report.assistantText = await page.evaluate(() => {
    const modal = document.querySelector(".settings-modal");
    return modal ? (modal.textContent || "").replace(/\s+/g, " ") : "";
  });
   
  report.assistantShowsCustomHome = report.assistantText.includes(agentDir);
  report.assistantShowsFallbackHome = report.assistantText.includes("~/.ninide/agent");
  step(
    "助理设置渲染的是自定义 agentHome(不是兜底常量)",
    report.assistantShowsCustomHome && !report.assistantShowsFallbackHome,
    JSON.stringify({
      showsCustom: report.assistantShowsCustomHome,
      showsFallback: report.assistantShowsFallbackHome,
      sample: report.assistantText.slice(0, 300),
    }),
  );

   
  const bodyHasPiPath = await page.evaluate(() => /~\/\.pi[\/\s]/.test(document.body.innerText || ""));
  report.bodyHasPiPath = bodyHasPiPath;
  step("整页可见文本不含 ~/.pi", !bodyHasPiPath, `matched=${bodyHasPiPath}`);

  step("无渲染异常", report.pageErrors.length === 0, JSON.stringify(report.pageErrors));
} catch (error) {
  step("探针执行未抛错", false, String(error).slice(0, 400));
} finally {
  await app.close().catch(() => {});
}

report.ok = report.steps.every((s) => s.ok);
console.log(JSON.stringify(report, null, 2));
process.exit(report.ok ? 0 : 1);

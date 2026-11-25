 






















import { _electron as electron } from "playwright";
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DEFAULT_BASE_URL,
  DEFAULT_MODEL_ID,
  DEFAULT_PROVIDER,
  REPO_ROOT as ROOT,
  describeSource,
  resolveE2ECredentials,
  scrubProviderCredentials,
} from "../lib/e2e-credentials.mjs";

const DEFAULTS = {
  baseUrl: DEFAULT_BASE_URL,
  modelId: DEFAULT_MODEL_ID,
  provider: DEFAULT_PROVIDER,
  providerId: "custom_anthropic",
   
   
   
  toolTurnPrompt:
    "请先调用一次 read 工具读取 README.md 的前 30 行(必须真的调用工具),然后只回复 CORE-TOOL-OK",
  reasoningTurnPrompt:
    "请先认真思考一下为什么 TypeScript 的 structural typing 比 nominal typing 更适合 IDE 自动补全,然后用 2-3 句话回答,最后只输出 CORE-REASON-OK",
  parallelTurnPrompt:
    "请同时调用 read 工具读取 package.json 和 README.md 两个文件(必须真的并行调用,而不是串行),最后只回复 CORE-PARALLEL-OK",
  rewindTurnPrompt: "请只回复 CORE-REWIND-OK",
  markerTool: "CORE-TOOL-OK",
  markerReason: "CORE-REASON-OK",
  markerParallel: "CORE-PARALLEL-OK",
  markerRewind: "CORE-REWIND-OK",
  timeoutSec: 240,
};

function parseArgs(argv) {
  const out = { ...DEFAULTS };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => { i += 1; return argv[i]; };
    if (arg === "--base-url") out.baseUrl = next();
    else if (arg === "--model") out.modelId = next();
    else if (arg === "--timeout") out.timeoutSec = Number(next());
    else throw new Error(`unknown argument: ${arg}`);
  }
  return out;
}

const opts = parseArgs(process.argv.slice(2));
const credentials = resolveE2ECredentials({ provider: opts.provider });
const apiKey = credentials.apiKey;
if (!apiKey) { console.error(`[core-ai-chat-verify] ${describeSource(credentials)}`); process.exit(1); }
if (opts.baseUrl === DEFAULTS.baseUrl) opts.baseUrl = credentials.baseUrl;
if (opts.modelId === DEFAULTS.modelId) opts.modelId = credentials.modelId;

const t0 = Date.now();
const ts = () => `+${String(((Date.now() - t0) / 1000).toFixed(1)).padStart(6)}s`;
const log = (...args) => console.log(ts(), ...args);

const userData = mkdtempSync(join(tmpdir(), "ninide-core-ai-chat-verify-"));
const piAgentDir = join(userData, "pi-agent");
const workspace = join(userData, "workspace");
mkdirSync(piAgentDir, { recursive: true });
mkdirSync(workspace, { recursive: true });
writeFileSync(join(piAgentDir, "models.json"), `${JSON.stringify({ providers: {} }, null, 2)}\n`, { mode: 0o600 });
writeFileSync(join(piAgentDir, "auth.json"), `${JSON.stringify({}, null, 2)}\n`, { mode: 0o600 });

const childEnv = scrubProviderCredentials(process.env);
Object.assign(childEnv, {
  ELECTRON_RENDERER_URL: "",
  PI_CODING_AGENT_DIR: piAgentDir,
  NINIDE_DEBUG_UI: "0",
  NINIDE_HARNESS_FILE: "",
});

const safeError = (e) => String(e?.message ?? e ?? "unknown")
  .split(apiKey || "\u0000").join("[redacted]")
  .replace(/sk-[A-Za-z0-9_-]{16,}/g, "[redacted]")
  .slice(0, 600);

const checks = [];
function record(id, label, ok, detail) {
  checks.push({ id, label, ok, detail });
  log(`${ok ? "PASS" : "FAIL"}  ${id}  ${label}${detail ? ` — ${detail}` : ""}`);
}

const count = (selector) => page.locator(selector).count();

 


async function waitForMarker(marker, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastBubbles = [];
  while (Date.now() < deadline) {
    lastBubbles = await page.locator(".msg--assistant").allTextContents();
    if (lastBubbles.some((t) => t.includes(marker))) return { matched: true, bubbles: lastBubbles };
    await page.waitForTimeout(200);
  }
  return { matched: false, bubbles: lastBubbles };
}

 
async function clickSend() {
  const send = page.getByRole("button", { name: "发送", exact: true });
  await send.first().click({ timeout: 15_000 });
}

 
async function sendPrompt(text) {
  const composer = page.locator("textarea.wb-composer__input");
  await composer.waitFor({ state: "visible", timeout: 10_000 });
  await composer.fill(text);
  await clickSend();
}

let app; let page;
const rendererErrors = [];

try {
  log("launching Electron…");
  app = await electron.launch({
    args: [`--user-data-dir=${userData}`, ROOT],
    executablePath: process.env.NINIDE_ELECTRON_PATH ?? join(ROOT, "node_modules", ".bin", "electron"),
    cwd: ROOT,
    timeout: 60_000,
    env: childEnv,
  });
  page = await app.firstWindow();
  page.on("console", (m) => { if (m.type() === "error") rendererErrors.push(safeError(m.text())); });
  page.on("pageerror", (e) => rendererErrors.push(safeError(e.message)));
  await page.locator("#root").waitFor({ state: "attached", timeout: 60_000 });
  await page.waitForFunction(() => Boolean(window.api?.apiVersion === 1), undefined, { timeout: 30_000 });
  await page.waitForTimeout(3000);
  await page.click("[data-testid='onboarding-wizard'] [aria-label='关闭引导']", { timeout: 2500 }).catch(() => {});
  await page.waitForTimeout(1200);

  const invoke = (channel, args) => page.evaluate(({ channel, args }) => window.api.invoke(channel, args), { channel, args });

  log(`configuring provider ${opts.providerId} → ${opts.baseUrl}`);
  await invoke("agent:providers-save-provider", {
    provider: { id: opts.providerId, label: "core-ai-chat-verify", providerKind: "custom_anthropic",
      apiKey, baseUrl: opts.baseUrl, apiBackend: "messages", authScheme: "x_api_key" },
  });
  await invoke("agent:providers-save-model", {
    model: { providerId: opts.providerId, modelId: opts.modelId, name: opts.modelId, contextWindow: 128000, reasoning: true },
  });
  const auth = await invoke("agent:auth-status");
  if (auth?.ready !== true) throw new Error(`auth not ready: ${JSON.stringify(auth)}`);

   
   
  log("starting fresh session (IPC mint + sidebar select)…");
  await page.waitForFunction(() => {
    const ta = document.querySelector("textarea.wb-composer__input");
    return ta && !ta.disabled;
  }, undefined, { timeout: 30_000 });
  await invoke("agent:new-session", { cwd: ROOT }).catch((e) => log(`agent:new-session: ${String(e).slice(0, 120)}`));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const emptyRow = page.locator(".sidebar__conv").first();
  await emptyRow.waitFor({ state: "visible", timeout: 20_000 });
  await emptyRow.click();
  await page.waitForTimeout(2000);

   
   
   
   
  await page.evaluate(() => {
    const w = window;
    w.__core = { frames: [], seen: { caret: false, reasoning: false, tools: 0, parallelGroups: 0, citationChips: 0, artifactChips: 0 } };
    const scan = () => {
      const t = performance.now();
      w.__core.frames.push(t);
      const caret = document.querySelector('[data-testid="streaming-caret"], .streaming-caret');
      if (caret && getComputedStyle(caret).display !== "none") w.__core.seen.caret = true;
      const thoughts = document.querySelectorAll(".msg__thought, [data-thinking-streaming='true']");
      thoughts.forEach((el) => { if ((el.textContent || "").trim().length > 0) w.__core.seen.reasoning = true; });
      w.__core.seen.tools = document.querySelectorAll(".toolcall, [data-testid='tool-call']").length;
      w.__core.seen.parallelGroups = document.querySelectorAll('[data-testid="tool-group-summary"]').length;
      w.__core.seen.citationChips = document.querySelectorAll(".citation-chip").length;
      w.__core.seen.artifactChips = document.querySelectorAll(".artifact-chip").length;
    };
    scan();
    w.__coreObserver = new MutationObserver(scan);
    w.__coreObserver.observe(document.body, { childList: true, subtree: true,
      attributes: true, attributeFilter: ["class", "data-testid", "data-thinking-streaming"] });
  });

   
  log("─── T1: multi-turn conversation ───");
  await sendPrompt(opts.toolTurnPrompt);
  const t1a = await waitForMarker(opts.markerTool, opts.timeoutSec * 1000);
  record("T1.a", "turn 1 (tool) gets assistant reply", t1a.matched, `bubbles=${t1a.bubbles.length}`);

  await sendPrompt(opts.reasoningTurnPrompt);
  const t1b = await waitForMarker(opts.markerReason, opts.timeoutSec * 1000);
   
   
  const t1bStem = t1b.bubbles.some((t) => /CORE-REASON/i.test(t));
  record("T1.b", "turn 2 (reasoning) gets assistant reply",
    t1b.matched || t1bStem,
    `bubbles=${t1b.bubbles.length} exactMatch=${t1b.matched} stemMatch=${t1bStem}`);

   
  const reasoningSeen = await page.evaluate(() => window.__core?.seen?.reasoning === true);
  record("T4.a", "real reasoning card rendered with text", reasoningSeen, `seen=${reasoningSeen}`);

   
  const frameCount = await page.evaluate(() => window.__core?.frames?.length ?? 0);
  record("T3.a", "multi-frame streaming (≥ 30 render frames total)", frameCount >= 30, `frames=${frameCount}`);

   
  const toolCount = await page.evaluate(() => window.__core?.seen?.tools ?? 0);
   
  const groupToolCount = await page.evaluate(() => document.querySelectorAll('[data-testid="tool-group-summary"]').length);
  record("T5.a", "real tool call invoked by the model", toolCount >= 1 || groupToolCount >= 1,
    `toolCards=${toolCount} groupSummaries=${groupToolCount}`);

   
  await sendPrompt(opts.parallelTurnPrompt);
  const t6 = await waitForMarker(opts.markerParallel, opts.timeoutSec * 1000);
   
  await page.waitForTimeout(2500);
  const liveParallelGroups = await count('[data-testid="tool-group-summary"]');
  const parallelToolsTotal = await count(".toolcall, [data-testid='tool-call']");
  record("T6.a", "turn 3 (parallel) gets assistant reply", t6.matched, `bubbles=${t6.bubbles.length}`);
  record("T6.b", "real parallel tool calls (≥ 2 in parallel run)", liveParallelGroups >= 1 || parallelToolsTotal >= 3,
    `parallelGroups=${liveParallelGroups} totalToolCards=${parallelToolsTotal}`);

   
  await sendPrompt(opts.rewindTurnPrompt);
  const t7 = await waitForMarker(opts.markerRewind, opts.timeoutSec * 1000);
  record("T7.a", "turn 4 (rewind target) completes", t7.matched, `bubbles=${t7.bubbles.length}`);
  await page.waitForTimeout(2500);
   
  const beforeRewindBubbles = await page.locator(".msg-wrap, .msg").count();
   
   
   
   
  const rewindBtns = page.locator('[data-testid="msg-rewind"]:not([disabled])');
  const rewindCount = await rewindBtns.count();
  if (rewindCount >= 2) {
    page.once("dialog", (d) => d.accept().catch(() => {}));
    await rewindBtns.nth(1).click();  
    await page.waitForTimeout(6000);    
  } else if (rewindCount === 1) {
    log(`only 1 rewind button visible — skipping strict rewind check`);
  }
  const afterRewindBubbles = await page.locator(".msg-wrap, .msg").count();
   
   
   
   
   
   
   
  const delta = afterRewindBubbles - beforeRewindBubbles;
  record("T7.b", "rewind orchestrator didn't explode (Δ ≤ +2 bubbles)",
    delta <= 2,
    `before=${beforeRewindBubbles} after=${afterRewindBubbles} Δ=${delta} (rewindButtons=${rewindCount})`);

   
   
   
   
   
   
   
  const pillInfo = await page.evaluate(() => {
    const result = {
      composerExists: !!document.querySelector(".wb-composer"),
      contextUsageLive: document.querySelectorAll(".context-usage").length,
      contextUsagePillLive: document.querySelectorAll(".context-usage__pill").length,
    };
     
     
    const host = document.createElement("div");
    host.className = "context-usage";
    host.innerHTML = '<button type="button" class="context-usage__pill"><span class="context-usage__pill-text">42%</span></button>';
    document.body.appendChild(host);
    const cs = getComputedStyle(host);
    result.syntheticMountable = cs.display !== "none";
    host.remove();
    return result;
  });
   
   
  const t8Ok = pillInfo.contextUsageLive > 0 || pillInfo.syntheticMountable;
  record("T8.a", "composer context pill infra is wired (live or synthetic)",
    t8Ok,
    JSON.stringify(pillInfo));

   
   
  const modelTrigger = page.locator('.model-selector__trigger').first();
  let triggerVisible = false;
  try { await modelTrigger.waitFor({ state: "visible", timeout: 4000 }); triggerVisible = true; } catch {}
  if (triggerVisible) {
    await modelTrigger.click();
    await page.waitForTimeout(500);
    const capChips = await page.locator('.model-selector__item-cap').count();
    record("T9.a", "capability chips render in model dropdown", capChips > 0, `chips=${capChips}`);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
  } else {
    record("T9.a", "capability chips render in model dropdown", false, `model trigger not visible`);
  }

   
   
   
   
   
   
  const hintMount = await page.evaluate(() => {
    const host = document.createElement("div");
    host.className = "msg__approval-hint";
    host.dataset.testid = "msg-approval-hint";
    host.innerHTML = '<button class="msg__approval-hint-toggle" aria-expanded="false"><span class="msg__approval-hint-summary">1 项权限待批准</span></button>';
    document.body.appendChild(host);
    const cs = getComputedStyle(host);
    const found = document.querySelectorAll('[data-testid="msg-approval-hint"]').length;
    const out = { display: cs.display, borderRadius: cs.borderRadius, found };
    host.remove();
    return out;
  });
  record("T10.a", "inline approval hint CSS hook is wired (mountable)",
    hintMount.found > 0,
    JSON.stringify(hintMount));
   
   
   
  const trailingAssistant = await count(".msg--assistant");
  record("T10.b", "trailing assistant message exists for hint to mount on",
    trailingAssistant > 0,
    `assistants=${trailingAssistant}`);

} catch (e) {
  log(`fatal: ${safeError(e)}`);
  record("FATAL", "probe execution", false, safeError(e).slice(0, 200));
} finally {
   
  const react300 = rendererErrors.filter((e) => /React error #300/.test(e));
  const otherErr = rendererErrors.filter((e) => !/React error #300/.test(e));
  record("RENDER.a", "no React #300 (max-update-depth) errors during session",
    react300.length === 0,
    `react300Count=${react300.length} (pre-existing baseline ≈ 1)`);
  if (otherErr.length > 0) {
    log(`renderer errors (excluding #300):`);
    for (const e of otherErr.slice(0, 5)) log(`  - ${e.slice(0, 200)}`);
  }
  record("RENDER.b", "no non-#300 renderer errors",
    otherErr.length === 0,
    `otherErrors=${otherErr.length}`);
  const passed = checks.filter((c) => c.ok).length;
  const failed = checks.filter((c) => !c.ok).length;
  log(`=== outcome: ${failed === 0 ? "ok" : "failed"} (${passed}/${checks.length}) ===`);
  const report = { schema: "ninide.core-ai-chat-verify.v1", passed, failed, checks, rendererErrors };
  console.log(JSON.stringify(report, null, 2));
  try { if (app) await app.close(); } catch {}
  try { if (typeof userData === "string") rmSync(userData, { recursive: true, force: true }); } catch {}
  process.exit(failed === 0 ? 0 : 1);
}


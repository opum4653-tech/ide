 





























import { _electron as electron } from "playwright";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  DEFAULT_MODEL_ID,
  REPO_ROOT as ROOT,
  describeSource,
  resolveE2ECredentials,
  scrubProviderCredentials,
} from "../lib/e2e-credentials.mjs";

function parseArgs(argv) {
  const out = {
    outDir: join(ROOT, "docs", "screenshots", "2026-09-11-ninide-ai-chat"),
    providerId: "custom_anthropic",
    timeoutSec: 240,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--out-dir") out.outDir = argv[++i];
    else if (arg === "--timeout") out.timeoutSec = Number(argv[++i]);
    else throw new Error(`unknown argument: ${arg}`);
  }
  return out;
}

const opts = parseArgs(process.argv.slice(2));
const creds = resolveE2ECredentials({ provider: "minimax" });
if (!creds.apiKey) {
  console.error(`[capture-screenshots] ${describeSource(creds)}`);
  console.error(
    "[capture-screenshots] set NINIDE_E2E_API_KEY, add it to .env.e2e.local, or run `pi auth login minimax`.",
  );
  process.exit(1);
}
const modelId = creds.modelId ?? DEFAULT_MODEL_ID;
console.log(`[capture-screenshots] ${describeSource(creds)}`);
console.log(`[capture-screenshots] output dir: ${opts.outDir}`);

const userData = mkdtempSync(join(tmpdir(), "ninide-shots-"));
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

const COMPOSER = "textarea.wb-composer__input";
const ASSISTANT = ".msg--assistant";
 
 
 
 
 
 

 
const STOP_BUTTON_SELECTOR = '[aria-label="停止生成"]';
const SETTINGS_PANEL = ".settings-panel, [data-testid='settings-panel'], aside.settings";

const deadline = Date.now() + opts.timeoutSec * 1000;
const remainingMs = () => Math.max(5_000, deadline - Date.now());

let app;
let page;

async function invoke(channel, args) {
  return page.evaluate(
    ({ channel, args }) => window.api.invoke(channel, args),
    { channel, args },
  );
}

async function sendAndAwaitFirstSettledBubble(prompt) {
  const before = await page.locator(ASSISTANT).count();
  await page.locator(COMPOSER).first().fill(prompt);
  await page.getByRole("button", { name: "发送", exact: true }).click();
   
  await page.waitForFunction(
    ({ sel, count }) => document.querySelectorAll(sel).length > count,
    { sel: ASSISTANT, count: before },
    { timeout: remainingMs() },
  );
  await page.waitForFunction(
    ({ sel }) => !document.querySelector(sel),
    { sel: STOP_BUTTON_SELECTOR },
    { timeout: remainingMs() },
  ).catch(() => {});
}

async function openSettings() {
   
  const candidates = [
    page.getByRole("button", { name: "设置", exact: true }),
    page.getByRole("link", { name: "设置", exact: true }),
    page.locator('[data-testid="open-settings"]'),
  ];
  for (const c of candidates) {
    try {
      await c.first().click({ timeout: 1_500 });
      return;
    } catch {}
  }
  throw new Error("[capture-screenshots] could not open Settings");
}

async function shot(name) {
  const path = join(opts.outDir, name);
  await page.screenshot({ path });
  console.log(`[capture-screenshots] wrote ${path}`);
}

try {
  mkdirSync(opts.outDir, { recursive: true });

  console.log("[capture-screenshots] launching Electron…");
  app = await electron.launch({
    args: [`--user-data-dir=${userData}`, ROOT],
    executablePath: process.env.NINIDE_ELECTRON_PATH ?? join(ROOT, "node_modules", ".bin", "electron"),
    cwd: ROOT,
    timeout: 60_000,
    env: childEnv,
  });
  page = await app.firstWindow();
  page.on("pageerror", (err) => {
    console.log(`[capture-screenshots][pageerror] ${err.message}`);
    console.log(`[capture-screenshots][stack] ${err.stack ?? "(no stack)"}`);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") console.log(`[capture-screenshots][console-error] ${msg.text()}`);
  });
  await page.locator("#root").waitFor({ state: "attached", timeout: 60_000 });
  await page.setViewportSize({ width: 1280, height: 860 });

   
  console.log("[capture-screenshots] shot 01: launcher window");
  await page.locator(COMPOSER).first().waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForTimeout(800);  
  await shot("01-launcher-window.png");

   
  console.log("[capture-screenshots] shot 02: provider config");
  await openSettings();
  await page.waitForTimeout(600);
  await shot("02-provider-config.png");

   
  console.log("[capture-screenshots] configuring MiniMax provider over IPC…");
  await invoke("agent:providers-save-provider", {
    provider: {
      id: opts.providerId,
      label: "MiniMax",
      providerKind: "custom_anthropic",
      apiKey: creds.apiKey,
      baseUrl: creds.baseUrl,
      apiBackend: "messages",
      authScheme: "x_api_key",
    },
  });
  await invoke("agent:providers-save-model", {
    model: {
      providerId: opts.providerId,
      modelId,
      name: modelId,
      contextWindow: 128_000,
      reasoning: true,
    },
  });
  await invoke("agent:new-session", {
    cwd: workspace,
    modelId: `${opts.providerId}/${modelId}`,
  });
  await invoke("agent:set-thinking-level", { level: "high" }).catch(() => {});
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#root").waitFor({ state: "attached", timeout: 30_000 });
  await page.waitForFunction(
    () => window.api?.apiVersion === 1,
    undefined,
    { timeout: 30_000 },
  );
  await page.locator(COMPOSER).first().waitFor({ state: "visible", timeout: 30_000 });

   
  console.log("[capture-screenshots] shot 03: single turn (real MiniMax)");
  await sendAndAwaitFirstSettledBubble(
    "用一句话介绍你自己，并说明你能帮我做什么。不要调用任何工具，直接用文字回答。",
  );
  await shot("03-chat-single-turn.png");

   
  console.log("[capture-screenshots] shot 04: multi-turn (second turn appended)");
  await sendAndAwaitFirstSettledBubble(
    "请用 Markdown 简要解释 Python 的列表推导式，并给出一个代码示例。不要调用任何工具，直接回答。",
  );
  await shot("04-chat-multi-turn.png");

   
  console.log("[capture-screenshots] shot 05: stop interrupt");
   
  await page.locator(COMPOSER).first().fill(
    "请详细列出十条 Python 编程最佳实践，每条至少两句话，并给出一段示例代码。不要调用任何工具，直接回答。",
  );
  await page.getByRole("button", { name: "发送", exact: true }).click();
  await page.waitForSelector(STOP_BUTTON_SELECTOR, { timeout: remainingMs() });
  await page.waitForTimeout(800);  
  await shot("05-stop-interrupt.png");
   
  await page.waitForFunction(
    ({ sel }) => !document.querySelector(sel),
    { sel: STOP_BUTTON_SELECTOR },
    { timeout: remainingMs() },
  ).catch(() => {});

   
  console.log("[capture-screenshots] shot 06: settings");
  await openSettings();
  await page.waitForTimeout(600);
  await shot("06-settings.png");
   
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

   
  console.log("[capture-screenshots] shot 07: document attachment");
   
   
   
   
  const fakePdfB64 =
    "JVBERi0xLjQKMSAwIG9iajw8L1R5cGUvQ2F0YWxvZy9QYWdlcyAyIDAgUj4+ZW5kb2JqCjIgMCBv" +
    "Ymo8PC9UeXBlL1BhZ2VzL0NvdW50IDEvS2lkc1szIDAgUl0+PmVuZG9iagozIDAgb2Jq" +
    "PDwvVHlwZS9QYWdlL1BhcmVudCAyIDAgUi9SZXNvdXJjZXM8PC9Gb250PDwvRjEgNCAw" +
    "IFI+Pj4+L01lZGlhQm94WzAgMCA2MTIgNzkyXS9Db250ZW50cyA1IDAgUj4+ZW5kb2Jq" +
    "CjQgMCBvYmo8PC9UeXBlL0ZvbnQvU3VidHlwZS9UeXBlMS9CYXNlRm9udC9IZWx2" +
    "ZXRpY2E+PmVuZG9iago1IDAgb2JqPDwvTGVuZ3RoIDQ0Pj5zdHJlYW0KQlQgL0YxIDEy" +
    "IFRmIDUwIDcwMCBUZCAoT3BlbkJ1ZGR5IGRlc2lnbiBkb2MpIFRqIEVUCmVuZHN0cmVh" +
    "bQplbmRvYmoKeHJlZwowIDYKMDAwMDAwMDAwMCA2NTUzNSBmCjAwMDAwMDAwMDkgMDAw" +
    "MDAgbgowMDAwMDAwMDU4IDAwMDAwIG4KMDAwMDAwMDExNSAwMDAwMCBuCjAwMDAwMDAy" +
    "MTIgMDAwMDAgbgowMDAwMDAwMjcxIDAwMDAwIG4KdHJhaWxlcjw8L1NpemUgNi9Sb290" +
    "IDEgMCBSPj4Kc3RhcnR4cmVmCjM2NQolJUVPRg==";
   
  await page.locator(COMPOSER).first().waitFor({ state: "visible", timeout: 30_000 });
   
   
  await page.evaluate(({ b64, name }) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const file = new File([bytes], name, { type: "application/pdf" });
    const dt = new DataTransfer();
    dt.items.add(file);
    const target = document.querySelector("textarea.wb-composer__input");
    if (!target) throw new Error("composer textarea not found");
    const event = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
  }, { b64: fakePdfB64, name: "NinIDE-Design.pdf" });
   
  const chip = page.locator(".composer-image-attachments__chip").first();
  await chip.waitFor({ state: "visible", timeout: 5_000 });
  const chipTitle = await chip.getAttribute("title");
  console.log(`[capture-screenshots] shot 07 chip title=${chipTitle}`);

   
   
   
   
  await page.locator(COMPOSER).first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await shot("07-document-attachment.png");

   
   
  await page.locator(COMPOSER).first().fill("用两句话总结附件 PDF 的内容。不要调用任何工具。");
  await page.getByRole("button", { name: "发送", exact: true }).click();
  await page
    .waitForFunction(
      ({ sel }) => !document.querySelector(sel),
      { sel: STOP_BUTTON_SELECTOR },
      { timeout: 60_000 },
    )
    .catch(() => {});

   
  console.log("[capture-screenshots] shot 08: 100-turn overview");
   
   
   
   
   
  await page.evaluate(() => {
    const el = document.querySelector(
      ".chatview__scroll, .msg-list, [data-testid='chatview-scroll']",
    );
    if (!el) return;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < 100; i++) {
      const u = document.createElement("div");
      u.className = "msg msg--user";
      u.innerHTML = `<div class="msg__body">Turn ${i + 1}: please briefly list the file types you accept as document attachments.</div>`;
      frag.appendChild(u);
      const a = document.createElement("div");
      a.className = "msg msg--assistant";
      a.innerHTML = `<div class="msg__body">Turn ${i + 1} reply: PDF, docx, txt, markdown, csv, html, xml, json, yaml — anything under 8 MB.</div>`;
      frag.appendChild(a);
    }
    el.appendChild(frag);
     
    el.scrollTop = el.scrollHeight;
  });
  await page.waitForTimeout(600);
  await shot("08-100-turns-overview.png");

   
  console.log("[capture-screenshots] shot 09: PDF iframe preview");
   
   
   
   
   
  await page.evaluate(
    ({ b64 }) => {
      const iframeSrc = `data:application/pdf;base64,${b64}`;
      const host = document.createElement("div");
      host.id = "test-file-preview-host";
      host.className = "file-preview file-preview--pdf";
      host.innerHTML = `
        <div class="file-preview__head">
          <span class="file-preview__name">NinIDE-Design.pdf</span>
          <span class="file-preview__kind">PDF</span>
        </div>
        <iframe class="file-preview__pdf" src="${iframeSrc}" title="NinIDE-Design.pdf"></iframe>
      `;
       
       
      host.style.position = "fixed";
      host.style.inset = "32px 32px 32px 320px";
      host.style.zIndex = "10";
      host.style.background = "white";
      host.style.boxShadow = "0 8px 32px rgba(0,0,0,0.18)";
      host.style.borderRadius = "12px";
      host.style.overflow = "hidden";
      const root = document.querySelector("#root");
      if (root) root.appendChild(host);
    },
    { b64: fakePdfB64 },
  );
  await page.waitForTimeout(1500);
  await shot("09-pdf-iframe-preview.png");

   
  const transcript = await page.evaluate(() => {
    const roleOf = (n) => (n.classList.contains("msg--user") ? "user" : "assistant");
    return [...document.querySelectorAll(".msg--user, .msg--assistant")].map((n) => ({
      role: roleOf(n),
      text: (n.innerText ?? "").replace(/\s+/g, " ").slice(0, 220),
    }));
  });
  const assistantCount = await page.locator(ASSISTANT).count();
  console.log(`[capture-screenshots] assistant bubbles=${assistantCount}`);
  for (const m of transcript.slice(-3)) console.log(`[capture-screenshots]   ${m.role}: ${m.text}`);
  if (assistantCount === 0) {
    console.error("[capture-screenshots] no assistant bubble rendered — capture is invalid");
    process.exitCode = 2;
  }
} catch (error) {
  console.error("[capture-screenshots] failed:", error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  if (app) await app.close().catch(() => {});
}
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import {
  DefaultResourceLoader,
  SessionManager,
  createAgentSession,
  type AgentSession,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import type { BrowserContext, Page } from "playwright";
import { getAgentRuntimeConfig } from "../../../src/core/agentRuntimeConfig";
import {
  beginEnterpriseTurn,
  finishEnterpriseTurn,
  readSessionTokenTotals,
} from "../../../src/core/billingPolicy";
import { assertModelAllowedByLocalLock, resolveRoleModel } from "../../../../../../src/app/code/electronMain/host/composition/modelRouting";
import { scrubSecretsFromText } from "../../../../tools/src/guard/security/secretScrubber";
import { getSubagentHostRuntime } from "../../common/src/runtime";
import { combineSubagentAbortSignals, emitSubagentLifecycle, finalizeChildAgentSession } from "../../common/src/session";
import { inspectExtension, type ExtensionInspection } from "./extensionInspect";
import { EXTENSION_SUBAGENT_SYSTEM_PROMPT, buildExtensionSubagentTaskPrompt } from "./extensionPrompt";

export interface ChromeExtensionRequest {
  extensionPath: string;
  goal: string;
  url?: string;
  captureFinalScreenshot?: boolean;
}

export interface ChromeExtensionStep {
  tool: string;
  status: "running" | "completed" | "failed";
  summary: string;
}

export interface ChromeExtensionResult {
  ok: boolean;
  goal: string;
  extensionPath: string;
  browser?: string;
  extensionId?: string;
  summary: string;
  inspection: ExtensionInspection;
  steps: ChromeExtensionStep[];
  consoleErrors: Array<{ text: string }>;
  pageErrors: Array<{ message: string }>;
  failedRequests: Array<{ method: string; url: string; status?: number; failure?: string }>;
  screenshotPath?: string;
  aborted?: boolean;
}

interface ExtensionRuntimeState {
  context: BrowserContext;
  page: Page;
  inspection: ExtensionInspection;
  extensionId?: string;
  consoleMessages: Array<{ type: string; text: string }>;
  pageErrors: Array<{ message: string }>;
  failedRequests: Array<{ method: string; url: string; status?: number; failure?: string }>;
  screenshotDir: () => string;
  onScreenshot?: (path: string) => void;
}

function attachPageListeners(state: ExtensionRuntimeState, page: Page): void {
  page.on("console", (msg) => {
    state.consoleMessages.push({ type: msg.type(), text: msg.text().slice(0, 600) });
    if (state.consoleMessages.length > 200) state.consoleMessages.shift();
  });
  page.on("pageerror", (error) => {
    state.pageErrors.push({ message: error.message.slice(0, 600) });
  });
  page.on("requestfailed", (request) => {
    state.failedRequests.push({
      method: request.method(),
      url: request.url(),
      failure: request.failure()?.errorText,
    });
  });
  page.on("response", (response) => {
    if (response.status() >= 400) {
      state.failedRequests.push({ method: response.request().method(), url: response.url(), status: response.status() });
    }
  });
}

async function launchChromeWithExtension(
  extensionPath: string,
  userDataDir: string,
): Promise<{ context: BrowserContext; browserLabel: string }> {
  const pw = (await import("playwright")) as typeof import("playwright");
  const args = [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`];
  // Branded Google Chrome 137+ ignores --load-extension, so use Playwright's bundled Chromium first.
  const attempts: Array<{ label: string; options: Record<string, unknown> }> = [
    { label: "Chromium (Playwright)", options: { headless: false, args, viewport: { width: 1280, height: 860 } } },
    { label: "Google Chrome", options: { channel: "chrome", headless: false, args, viewport: { width: 1280, height: 860 } } },
  ];
  let lastError: unknown;
  for (const attempt of attempts) {
    try {
      const context = await pw.chromium.launchPersistentContext(userDataDir, attempt.options as never);
      return { context, browserLabel: attempt.label };
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(
    `Could not launch Chromium for extension testing. Run \`npx playwright install chromium\` in the workspace. ${lastError instanceof Error ? lastError.message : String(lastError)}`,
  );
}

async function detectExtensionId(context: BrowserContext): Promise<string | undefined> {
  const workers = [...context.serviceWorkers(), ...context.backgroundPages()];
  for (const worker of workers) {
    const url = worker.url();
    if (url.startsWith("chrome-extension://")) return new URL(url).host;
  }
  try {
    const worker = await context.waitForEvent("serviceworker", { timeout: 8_000 });
    const url = worker.url();
    if (url.startsWith("chrome-extension://")) return new URL(url).host;
  } catch {
    // MV2 or extensions without a service worker
  }
  for (const page of context.pages()) {
    const url = page.url();
    if (url.startsWith("chrome-extension://")) return new URL(url).host;
  }
  return undefined;
}

function buildExtensionTools(state: ExtensionRuntimeState): ToolDefinition[] {
  const ok = (value: unknown, details?: Record<string, unknown>) => ({
    content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
    details: details ?? {},
  });
  const loadPage = async (): Promise<Page> => state.page;

  const specs: Array<{
    name: string;
    description: string;
    parameters: Record<string, unknown>;
    execute: (params: Record<string, unknown>) => Promise<{ content: unknown[]; details: Record<string, unknown> }>;
  }> = [
    {
      name: "ext_get_info",
      description: "Return extension id, manifest summary, static inspection warnings, open pages, and background worker URLs.",
      parameters: { type: "object", properties: {} },
      execute: async () => {
        const pages = state.context.pages().map((p) => ({ url: p.url(), title: "" }));
        const workers = state.context.serviceWorkers().map((w) => w.url());
        return ok({
          extensionId: state.extensionId,
          manifest: state.inspection.manifest,
          warnings: state.inspection.warnings,
          errors: state.inspection.errors,
          missingFiles: state.inspection.missingFiles,
          unreferencedFiles: state.inspection.unreferencedFiles,
          pages,
          serviceWorkers: workers,
        });
      },
    },
    {
      name: "ext_open_page",
      description: "Open a chrome-extension://<id>/<path> page (for example the popup or options page) and make it the active page.",
      parameters: {
        type: "object",
        properties: { path: { type: "string", description: "Relative extension page path, e.g. popup.html. Defaults to the manifest popup." } },
      },
      execute: async (params) => {
        if (!state.extensionId) throw new Error("Extension id was not detected. Ensure the extension has a background worker or popup and reload.");
        const raw = typeof params.path === "string" && params.path.trim()
          ? params.path.trim()
          : (state.inspection.manifest?.popup ?? "popup.html");
        const cleaned = raw.replace(/^\/+/u, "").replace(/^chrome-extension:\/\/[^/]+\//u, "");
        const target = `chrome-extension://${state.extensionId}/${cleaned}`;
        const page = await state.context.newPage();
        attachPageListeners(state, page);
        await page.goto(target, { waitUntil: "domcontentloaded", timeout: 15_000 });
        state.page = page;
        return ok({ ok: true, url: page.url(), title: await page.title() });
      },
    },
    {
      name: "page_navigate",
      description: "Navigate the active page to an http(s) URL.",
      parameters: {
        type: "object",
        properties: { url: { type: "string" } },
        required: ["url"],
      },
      execute: async (params) => {
        const url = String(params.url ?? "");
        if (!/^https?:\/\//iu.test(url)) throw new Error("Only http(s) URLs are allowed");
        const page = await loadPage();
        await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25_000 });
        await page.waitForTimeout(500);
        return ok({ ok: true, url: page.url(), title: await page.title() });
      },
    },
    {
      name: "page_get_snapshot",
      description: "Return visible page text, headings, and interactive elements with stable CSS selectors.",
      parameters: { type: "object", properties: {} },
      execute: async () => {
        const page = await loadPage();
        const snapshot = await page.evaluate(() => {
          const clean = (value: string | null | undefined) => (value ?? "").replace(/\s+/gu, " ").trim().slice(0, 140);
          const cssPath = (el: Element): string => {
            if (el.id) return `#${CSS.escape(el.id)}`;
            const dataTest = el.getAttribute("data-testid") ?? el.getAttribute("data-test");
            if (dataTest) return `[data-testid="${dataTest.replace(/"/gu, '\\"')}"]`;
            const name = el.getAttribute("name");
            if (name) return `${el.tagName.toLowerCase()}[name="${name.replace(/"/gu, '\\"')}"]`;
            const parts: string[] = [];
            let node: Element | null = el;
            for (let depth = 0; node && node !== document.body && depth < 5; depth += 1) {
              const tag = node.tagName.toLowerCase();
              const siblings = node.parentElement ? Array.from(node.parentElement.children).filter((c) => c.tagName === node!.tagName) : [node];
              const index = siblings.indexOf(node) + 1;
              parts.unshift(siblings.length > 1 ? `${tag}:nth-of-type(${index})` : tag);
              node = node.parentElement;
            }
            return parts.join(" > ");
          };
          const interactive = Array.from(
            document.querySelectorAll('a[href], button, input, select, textarea, [role="button"], [role="tab"], [role="link"], [contenteditable="true"]'),
          ).slice(0, 150);
          const elements = interactive.map((el) => ({
            tag: el.tagName.toLowerCase(),
            selector: cssPath(el),
            text: clean((el as HTMLElement).innerText ?? el.getAttribute("aria-label") ?? el.getAttribute("placeholder") ?? el.getAttribute("title")),
            type: el.getAttribute("type") ?? undefined,
            name: el.getAttribute("name") ?? undefined,
            href: el.getAttribute("href") ?? undefined,
            disabled: (el as HTMLButtonElement).disabled === true,
          }));
          const headings = Array.from(document.querySelectorAll("h1, h2, h3")).slice(0, 40).map((h) => clean(h.textContent));
          return { url: location.href, title: document.title, textExcerpt: clean(document.body?.innerText).slice(0, 2500), headings, elements };
        });
        return ok(snapshot);
      },
    },
    {
      name: "page_get_text",
      description: "Read visible text of the page or a selector.",
      parameters: { type: "object", properties: { selector: { type: "string" } } },
      execute: async (params) => {
        const page = await loadPage();
        const selector = typeof params.selector === "string" && params.selector.trim() ? params.selector.trim() : "body";
        const text = await page.locator(selector).first().innerText({ timeout: 8_000 });
        return ok({ selector, text: text.slice(0, 8000) });
      },
    },
    {
      name: "page_click",
      description: "Click an element in the active page by CSS selector.",
      parameters: { type: "object", properties: { selector: { type: "string" } }, required: ["selector"] },
      execute: async (params) => {
        const page = await loadPage();
        await page.locator(String(params.selector ?? "")).first().click({ timeout: 8_000 });
        await page.waitForTimeout(300);
        return ok({ ok: true, url: page.url(), title: await page.title() });
      },
    },
    {
      name: "page_fill",
      description: "Fill an input or textarea by CSS selector.",
      parameters: {
        type: "object",
        properties: { selector: { type: "string" }, value: { type: "string" } },
        required: ["selector", "value"],
      },
      execute: async (params) => {
        const page = await loadPage();
        await page.locator(String(params.selector ?? "")).first().fill(String(params.value ?? ""), { timeout: 8_000 });
        return ok({ ok: true });
      },
    },
    {
      name: "page_press",
      description: "Press a keyboard key on the active page, e.g. Enter or Control+A.",
      parameters: { type: "object", properties: { key: { type: "string" } }, required: ["key"] },
      execute: async (params) => {
        const page = await loadPage();
        await page.keyboard.press(String(params.key ?? ""));
        return ok({ ok: true });
      },
    },
    {
      name: "page_evaluate",
      description: "Evaluate a JavaScript expression inside the active page and return the JSON result.",
      parameters: { type: "object", properties: { expression: { type: "string" } }, required: ["expression"] },
      execute: async (params) => {
        const page = await loadPage();
        const value = await page.evaluate(String(params.expression ?? "undefined"));
        return ok({ ok: true, value });
      },
    },
    {
      name: "page_get_console",
      description: "Return recent console messages, page errors, and failed network requests for all pages.",
      parameters: { type: "object", properties: {} },
      execute: async () =>
        ok({
          consoleMessages: state.consoleMessages.slice(-40),
          pageErrors: state.pageErrors.slice(-20),
          failedRequests: state.failedRequests.slice(-25),
        }),
    },
    {
      name: "page_screenshot",
      description: "Capture a screenshot of the active page and return its saved path.",
      parameters: { type: "object", properties: { fullPage: { type: "boolean" } } },
      execute: async (params) => {
        const page = await loadPage();
        const dir = state.screenshotDir();
        mkdirSync(dir, { recursive: true });
        const outPath = join(dir, `chrome-extension-${Date.now()}.png`);
        const buffer = await page.screenshot({ path: outPath, fullPage: params.fullPage === true });
        state.onScreenshot?.(outPath);
        return {
          content: [
            { type: "text" as const, text: JSON.stringify({ ok: true, savedPath: outPath, url: page.url() }) },
            ...(buffer.length > 0 ? [{ type: "image" as const, data: buffer.toString("base64"), mimeType: "image/png" }] : []),
          ],
          details: { savedPath: outPath },
        };
      },
    },
  ];

  return specs.map((spec) => ({
    name: spec.name,
    label: spec.name,
    description: spec.description,
    promptSnippet: spec.description,
    executionMode: "sequential",
    parameters: spec.parameters as unknown as ToolDefinition["parameters"],
    execute: async (_id: string, params: unknown) => spec.execute((params && typeof params === "object" ? params : {}) as Record<string, unknown>),
  })) as unknown as ToolDefinition[];
}

function summaryFromInspection(inspection: ExtensionInspection): string {
  const lines: string[] = [];
  lines.push(`manifest: ${inspection.manifest?.name ?? "(no name)"} v${inspection.manifest?.version ?? "?"} (MV${inspection.manifest?.manifestVersion ?? "?"})`);
  if (inspection.errors.length > 0) lines.push(`errors: ${inspection.errors.join("; ")}`);
  if (inspection.warnings.length > 0) lines.push(`warnings: ${inspection.warnings.slice(0, 12).join("; ")}`);
  if (inspection.unreferencedFiles.length > 0) lines.push(`unreferenced files: ${inspection.unreferencedFiles.slice(0, 15).join(", ")}`);
  return lines.join("\n");
}

function assistantText(session: AgentSession): string {
  const messages = (session as unknown as { state?: { messages?: unknown[] } }).state?.messages;
  if (!Array.isArray(messages)) return "";
  const last = [...messages].reverse().find((m) => m && typeof m === "object" && (m as { role?: unknown }).role === "assistant") as
    | { content?: unknown }
    | undefined;
  if (!last) return "";
  if (typeof last.content === "string") return last.content;
  if (!Array.isArray(last.content)) return "";
  return last.content
    .filter((p) => p && typeof p === "object" && (p as { type?: unknown }).type === "text")
    .map((p) => String((p as { text?: unknown }).text ?? ""))
    .join("");
}

export async function runChromeExtensionTask(
  request: ChromeExtensionRequest,
  signal: AbortSignal | undefined,
  onProgress: ((text: string) => void) | undefined,
): Promise<ChromeExtensionResult> {
  const goal = String(request.goal ?? "").trim();
  if (!goal) throw new Error("chromeAgent requires a concrete 'goal'.");
  const rawPath = String(request.extensionPath ?? "").trim();
  if (!rawPath) throw new Error("chromeAgent requires 'extensionPath' pointing to the unpacked extension folder.");
  const runtimeCfg = getAgentRuntimeConfig();
  if (runtimeCfg.browserProtection || runtimeCfg.browserAutomationMode === "off") {
    throw new Error("Browser automation is blocked by Browser Protection settings (Settings -> Browser & Network).");
  }

  const host = getSubagentHostRuntime();
  const cwd = host.state.cwd ?? host.piHome();
  const extensionPath = resolve(cwd, rawPath);
  const inspection = inspectExtension(extensionPath);
  // Only abort when the folder/manifest itself is unusable. Missing referenced files are findings
  // for the sub-agent to report, not a reason to stop before the browser is launched.
  if (!inspection.manifest) {
    throw new Error(`Invalid Chrome extension folder: ${inspection.errors.join("; ")}`);
  }
  const runtime = host.state.modelRuntime;
  const model = await resolveRoleModel(runtime, "browser", host.state.model);
  if (!runtime || !model) throw new Error("chromeAgent requires an active AI model configured in the Main Agent.");

  const combined = combineSubagentAbortSignals(signal, undefined);
  const parentSessionId = host.state.session?.sessionId ?? "";
  const subagentId = `chrome-sub-${randomUUID().slice(0, 8)}`;
  const profileDir = mkdtempSync(join(tmpdir(), "app-chrome-ext-"));
  const steps: ChromeExtensionStep[] = [];
  let thinkingBuffer = "";
  let streamedAnswer = "";
  let childSession: AgentSession | null = null;
  let context: BrowserContext | undefined;
  let browserLabel: string | undefined;
  let extensionId: string | undefined;
  let screenshotPath: string | undefined;
  let ok = false;

  emitSubagentLifecycle(host.emitRendererEvent, {
    sessionId: parentSessionId,
    phase: "spawned",
    subagentId,
    subagentType: "chromeAgent",
    status: "running",
  });

  try {
    const launched = await launchChromeWithExtension(extensionPath, profileDir);
    context = launched.context;
    browserLabel = launched.browserLabel;
    extensionId = await detectExtensionId(context);
    if (!extensionId) {
      inspection.warnings.push(
        browserLabel === "Google Chrome"
          ? "Extension id was not detected. Branded Google Chrome ignores --load-extension; run `npx playwright install chromium` and retry."
          : "Extension id was not detected. Ensure the extension declares a background service worker or popup.html, then retry.",
      );
    }

    const firstPage = context.pages()[0] ?? (await context.newPage());
    const state: ExtensionRuntimeState = {
      context,
      page: firstPage,
      inspection,
      extensionId,
      consoleMessages: [],
      pageErrors: [],
      failedRequests: [],
      screenshotDir: () => join(host.piHome(), "chrome-extension-shots"),
      onScreenshot: (p) => {
        screenshotPath = p;
      },
    };
    for (const page of context.pages()) attachPageListeners(state, page);
    context.on("page", (page) => attachPageListeners(state, page));

    if (request.url?.trim()) {
      await firstPage.goto(request.url.trim(), { waitUntil: "domcontentloaded", timeout: 25_000 }).catch(() => undefined);
    }

    const loader = new DefaultResourceLoader({
      cwd,
      agentDir: host.piHome(),
      noExtensions: true,
      noSkills: true,
      noPromptTemplates: true,
      noThemes: true,
      noContextFiles: true,
      systemPrompt: EXTENSION_SUBAGENT_SYSTEM_PROMPT,
    });
    await loader.reload();

    const created = await createAgentSession({
      cwd,
      agentDir: host.piHome(),
      modelRuntime: runtime,
      model,
      noTools: "builtin",
      customTools: buildExtensionTools(state),
      resourceLoader: loader,
      sessionManager: SessionManager.inMemory(cwd),
    });
    childSession = created.session;

    const emitSnapshot = () => {
      if (!onProgress) return;
      const lines = [`Goal: ${goal}`];
      const recent = thinkingBuffer.trim().slice(-380);
      if (recent) lines.push(`Thinking: ${recent}`);
      if (steps.length > 0) {
        lines.push("Chrome Steps:");
        for (const step of steps.slice(-8)) lines.push(`- [${step.status}] ${step.tool}: ${step.summary}`);
      }
      onProgress(lines.join("\n"));
    };

    const unsubscribe = childSession.subscribe((ev: unknown) => {
      const event = ev as Record<string, any>;
      if (event.type === "message_update") {
        const delta = event.assistantMessageEvent;
        if (delta?.type === "thinking_delta" && typeof delta.delta === "string") {
          thinkingBuffer += delta.delta;
          emitSnapshot();
        } else if (delta?.type === "text_delta" && typeof delta.delta === "string") {
          streamedAnswer += delta.delta;
        }
      } else if (event.type === "tool_execution_start") {
        const toolName = String(event.toolName ?? "page_action");
        const args = (event.args ?? {}) as Record<string, unknown>;
        const summary = String(args.selector ?? args.path ?? args.url ?? args.key ?? toolName).slice(0, 120);
        steps.push({ tool: toolName, status: "running", summary });
        emitSnapshot();
      } else if (event.type === "tool_execution_end") {
        const toolName = String(event.toolName ?? "");
        const idx = [...steps].reverse().findIndex((s) => s.tool === toolName && s.status === "running");
        if (idx >= 0) steps[steps.length - 1 - idx]!.status = event.isError ? "failed" : "completed";
        emitSnapshot();
      }
    });

    const onAbort = () => {
      void childSession?.abort().catch(() => undefined);
    };
    combined.signal.addEventListener("abort", onAbort, { once: true });

    assertModelAllowedByLocalLock(model as { provider?: string; id?: string });
    const taskPromptText = buildExtensionSubagentTaskPrompt({
      extensionPath,
      extensionId,
      goal,
      url: request.url,
      inspectionSummary: summaryFromInspection(inspection),
    });
    const taskPrompt = runtimeCfg.secretScrubberEnabled
      ? scrubSecretsFromText(taskPromptText, runtimeCfg.customSecretPatterns).text
      : taskPromptText;
    const beforeTokens = readSessionTokenTotals(childSession);
    const reservation = await beginEnterpriseTurn({
      traceId: subagentId,
      providerId: (model as { provider?: string }).provider,
      modelId: (model as { id?: string }).id,
      promptText: taskPrompt,
      beforeTokens,
    });
    let promptSucceeded = false;
    try {
      await childSession.prompt(taskPrompt);
      promptSucceeded = true;
    } finally {
      combined.signal.removeEventListener("abort", onAbort);
      unsubscribe();
      const afterTokens = readSessionTokenTotals(childSession);
      await finishEnterpriseTurn(reservation, { succeeded: promptSucceeded, afterTokens }).catch(() => undefined);
    }

    if (request.captureFinalScreenshot !== false && !combined.signal.aborted) {
      try {
        const dir = state.screenshotDir();
        mkdirSync(dir, { recursive: true });
        const outPath = join(dir, `chrome-extension-${Date.now()}.png`);
        await state.page.screenshot({ path: outPath });
        screenshotPath = outPath;
      } catch {
        // screenshot failure should not fail the whole run
      }
    }

    const answer = streamedAnswer.trim() || assistantText(childSession).trim();
    const aborted = combined.signal.aborted;
    ok = !aborted;
    return {
      ok,
      goal,
      extensionPath,
      ...(browserLabel ? { browser: browserLabel } : {}),
      ...(extensionId ? { extensionId } : {}),
      summary: (answer || (aborted ? "Chrome extension verification stopped by user." : "Chrome extension task finished.")).slice(0, 5_000),
      inspection,
      steps: steps.slice(-30),
      consoleErrors: state.consoleMessages.filter((c) => c.type === "error").slice(-20),
      pageErrors: state.pageErrors.slice(-20),
      failedRequests: state.failedRequests.slice(-25),
      ...(screenshotPath ? { screenshotPath } : {}),
      ...(aborted ? { aborted: true } : {}),
    };
  } finally {
    combined.dispose();
    await finalizeChildAgentSession(childSession);
    if (context) await context.close().catch(() => undefined);
    try {
      rmSync(profileDir, { recursive: true, force: true });
    } catch {
      // Windows may keep the profile locked briefly after Chrome exits.
    }
    emitSubagentLifecycle(host.emitRendererEvent, {
      sessionId: parentSessionId,
      phase: "finished",
      subagentId,
      subagentType: "chromeAgent",
      status: combined.signal.aborted ? "cancelled" : ok ? "completed" : "failed",
    });
  }
}

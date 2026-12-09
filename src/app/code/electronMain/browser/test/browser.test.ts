/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  resetAgentRuntimeConfigCacheForTest,
  updateAgentRuntimeConfig,
} from "../../host/agent/mainAgent/core/agentRuntimeConfig";
import { resetExecutionScopeCacheForTest } from "../../host/core/executionScope";
import appBrowserTools, {
  BROWSER_AGENT_TOOL_NAME,
  BROWSER_TOOL_NAMES,
  BROWSER_TOOL_SPECS,
  createBrowserMcpExporter,
  registerUnifiedBrowserTools,
} from "../../host/agent/tools/browser";
import { runBrowserSubagentTask } from "../../host/agent/subagents/browser";
import { browserGetSnapshot } from "../automationInspect";
import { BrowserCdpBridge } from "../cdp";
import { DEFAULT_EMULATION_STATE, normalizeEmulationPatch, resolveCdpNetworkConditions } from "../emulation";
import { getPageSourceCdp, getResourceContentCdp, listPageResourcesCdp } from "../inspector";
import { BrowserLockOverlay } from "../lockOverlay";
import { redactCookieList, redactHeaders, redactStorageEntries, redactText, redactUrl } from "../redaction";
import { buildReviewAuditFromSamples } from "../reviewAudit";
import { BrowserConfirmationGate, detectHumanGate, isOriginAllowed, validateNavigationUrl } from "../security";
import type { BrowserService } from "../service";
import { BrowserStorage, DEFAULT_BROWSER_SETTINGS } from "../storage";

const tempDirs: string[] = [];
let previousAgentDir: string | undefined;

beforeEach(() => {
  previousAgentDir = process.env.APP_AGENT_DIR;
  const agentDir = mkdtempSync(join(tmpdir(), "app-browser-agent-"));
  tempDirs.push(agentDir);
  process.env.APP_AGENT_DIR = agentDir;
  resetAgentRuntimeConfigCacheForTest(join(agentDir, "settings.sqlite"));
  resetExecutionScopeCacheForTest(join(agentDir, "settings.sqlite"));
  updateAgentRuntimeConfig({
    browserProtection: false,
    browserAutomationMode: "browser_tab",
  });
});

afterEach(() => {
  resetAgentRuntimeConfigCacheForTest(null);
  resetExecutionScopeCacheForTest(null);
  if (previousAgentDir === undefined) delete process.env.APP_AGENT_DIR;
  else process.env.APP_AGENT_DIR = previousAgentDir;
  for (const dir of tempDirs.splice(0)) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Windows may keep the SQLite test database locked until process exit.
    }
  }
});

describe("Unified Electron WebContentsView Browser architecture", () => {
  it("redacts headers, cookies, storage entries, JWTs, and sensitive URL query params", () => {
    expect(redactUrl("https://app.example.com/cb?token=secret123&page=2")).toBe(
      "https://app.example.com/cb?token=%5BREDACTED%5D&page=2",
    );
    const headers = redactHeaders({
      Authorization: "Bearer super-secret-jwt",
      Cookie: "sid=abc",
      "Content-Type": "application/json",
    });
    expect(headers.Authorization).toBe("[REDACTED]");
    expect(headers.Cookie).toBe("[REDACTED]");
    expect(headers["Content-Type"]).toBe("application/json");

    expect(redactText("Error: sk-abcdefghijklmno1234")).toContain("[REDACTED]");
    const storage = redactStorageEntries([
      { key: "auth_token", value: "tok_999" },
      { key: "theme", value: "dark" },
    ]);
    expect(storage[0]).toEqual({ key: "auth_token", value: "[REDACTED]", redacted: true });
    expect(storage[1]).toEqual({ key: "theme", value: "dark", redacted: false });

    const cookies = redactCookieList([{ name: "sessionid", domain: "example.com", httpOnly: true }]);
    expect(cookies[0].value).toBe("[REDACTED]");
    expect(cookies[0].name).toBe("sessionid");
  });

  it("blocks dangerous schemes while normalizing valid http/https/localhost/search inputs", () => {
    expect(validateNavigationUrl("javascript:alert(1)").ok).toBe(false);
    expect(validateNavigationUrl("file:///etc/passwd").ok).toBe(false);
    expect(validateNavigationUrl("data:text/html,hi").ok).toBe(false);
    expect(validateNavigationUrl("electron://app").ok).toBe(false);

    expect(validateNavigationUrl("localhost:3000/api")).toEqual({
      ok: true,
      url: "http://localhost:3000/api",
      origin: "http://localhost:3000",
    });
    expect(validateNavigationUrl("react.dev/learn")).toEqual({
      ok: true,
      url: "https://react.dev/learn",
      origin: "https://react.dev",
    });
    const search = validateNavigationUrl("vite webcontentsview docs", "duckduckgo");
    expect(search.ok).toBe(true);
    if (search.ok) expect(search.url).toContain("duckduckgo.com/?q=");
  });

  it("enforces origin policy, human-gate detection, and confirmation gate resolution", async () => {
    const blocked = isOriginAllowed(
      "https://evil.test/login",
      { ...DEFAULT_BROWSER_SETTINGS, blockedOrigins: ["https://evil.test"] },
      new Set(),
    );
    expect(blocked.allowed).toBe(false);

    const promptNeeded = isOriginAllowed(
      "https://docs.example.com",
      { ...DEFAULT_BROWSER_SETTINGS, strictOriginPrompt: true },
      new Set(),
    );
    expect(promptNeeded).toEqual({ allowed: true, needsPrompt: true, origin: "https://docs.example.com" });

    expect(
      detectHumanGate({ url: "https://site.test", title: "Verify you are human", textExcerpt: "", hasCaptchaFrame: true }),
    ).toContain("CAPTCHA");
    expect(
      detectHumanGate({ url: "https://shop.test/checkout", title: "Payment Method", textExcerpt: "", hasPaymentForm: true }),
    ).toContain("Payment");

    const gate = new BrowserConfirmationGate();
    let capturedId = "";
    const pending = gate.requestConfirmation(
      (req) => {
        capturedId = req.requestId;
        return true;
      },
      { kind: "download", title: "Download", message: "Allow?", origin: "https://example.com" },
      5_000,
    );
    expect(gate.resolveRequest(capturedId, { approved: true, rememberOrigin: true })).toBe(true);
    expect(await pending).toEqual({ approved: true, rememberOrigin: true });
  });

  it("persists bookmarks, history, and settings cleanly on disk", () => {
    const dir = mkdtempSync(join(tmpdir(), "app-browser-store-"));
    tempDirs.push(dir);
    const store = new BrowserStorage(dir);
    store.saveBookmarks([{ id: "b1", url: "https://app.dev", title: "App", createdAt: "2026-01-01" }]);
    store.saveHistory([{ id: "h1", url: "https://app.dev", title: "App", profile: "user", visitedAt: "2026-01-01" }]);
    store.saveSettings({ ...DEFAULT_BROWSER_SETTINGS, confirmDownloads: false });

    const reloaded = store.loadAll();
    expect(reloaded.bookmarks).toHaveLength(1);
    expect(reloaded.history).toHaveLength(1);
    expect(reloaded.settings.confirmDownloads).toBe(false);
  });

  it("exposes browserAgent to Main Agent, 48 internal CDP tools to sub-agent, and 49 MCP capabilities", async () => {
    expect(BROWSER_TOOL_SPECS).toHaveLength(48);
    expect(new Set(BROWSER_TOOL_NAMES).size).toBe(48);

    const mainRegistered = new Map<string, { executionMode?: string; execute: (id: string, p: Record<string, unknown>) => Promise<{ details: Record<string, unknown> }> }>();
    const fakeMainPi = {
      registerTool(def: { name: string; executionMode?: string; execute: (id: string, p: Record<string, unknown>) => Promise<{ details: Record<string, unknown> }> }) {
        mainRegistered.set(def.name, def);
      },
    } as unknown as ExtensionAPI;

    appBrowserTools({
      subagentExecutor: async (req) => ({
        ok: true,
        goal: req.goal,
        url: req.url ?? "https://localhost:3000",
        title: "Local App",
        summary: "Verified cleanly",
        steps: [{ tool: "browser_get_snapshot", status: "completed", summary: "snap" }],
        consoleErrors: [],
        pageErrors: [],
        failedRequests: [],
      }),
    })(fakeMainPi);

    expect([...mainRegistered.keys()]).toEqual([BROWSER_AGENT_TOOL_NAME]);
    expect(mainRegistered.get(BROWSER_AGENT_TOOL_NAME)?.executionMode).toBe("sequential");
    const agentRes = await mainRegistered.get(BROWSER_AGENT_TOOL_NAME)!.execute("call-sub-1", {
      goal: "Inspect localhost:3000",
      url: "https://localhost:3000",
    });
    expect(agentRes.details.ok).toBe(true);
    expect(agentRes.details.summary).toBe("Verified cleanly");

    const calls: Array<{ action: string; params: Record<string, unknown> }> = [];
    const internalRegistered = new Map<string, { executionMode?: string; execute: (id: string, p: Record<string, unknown>) => Promise<{ details: Record<string, unknown> }> }>();
    const fakeSubPi = {
      registerTool(def: { name: string; executionMode?: string; execute: (id: string, p: Record<string, unknown>) => Promise<{ details: Record<string, unknown> }> }) {
        internalRegistered.set(def.name, def);
      },
    } as unknown as ExtensionAPI;

    const dispatcher = async (action: string, params: Record<string, unknown>) => {
      calls.push({ action, params });
      return { ok: true, echoedAction: action, ...params };
    };
    registerUnifiedBrowserTools(fakeSubPi, dispatcher);

    expect([...internalRegistered.keys()]).toEqual([...BROWSER_TOOL_NAMES]);
    expect(internalRegistered.get("browser_get_tabs")?.executionMode).toBe("parallel");
    expect(internalRegistered.get("browser_get_styles")?.executionMode).toBe("parallel");
    expect(internalRegistered.get("browser_review_audit")?.executionMode).toBe("parallel");
    expect(internalRegistered.get("browser_click")?.executionMode).toBe("sequential");

    const navRes = await internalRegistered.get("browser_navigate")!.execute("call-1", { url: "https://localhost:3000" });
    expect(navRes.details.echoedAction).toBe("browser_navigate");

    const mcp = createBrowserMcpExporter(dispatcher);
    expect(mcp.capabilities).toHaveLength(49);
    expect(mcp.capabilities[0]!.id).toBe(BROWSER_AGENT_TOOL_NAME);
    const snap = await mcp.capabilities.find((c) => c.id === "browser_get_snapshot")!.invoke({ tabId: "tab-1" });
    expect(snap.echoedAction).toBe("browser_get_snapshot");
    expect(calls).toHaveLength(2);
  });

  it("normalizes emulation presets, rotation, and CDP network conditions cleanly", () => {
    const mobile = normalizeEmulationPatch(DEFAULT_EMULATION_STATE, {
      preset: "mobile",
      colorScheme: "dark",
      networkPreset: "slow3g",
    });
    expect(mobile).toMatchObject({
      preset: "mobile",
      width: 390,
      height: 844,
      mobile: true,
      hasTouch: true,
      colorScheme: "dark",
      networkPreset: "slow3g",
    });

    const rotated = normalizeEmulationPatch(mobile, { rotate: true });
    expect(rotated.width).toBe(844);
    expect(rotated.height).toBe(390);
    expect(rotated.preset).toBe("custom");

    expect(resolveCdpNetworkConditions(mobile)).toMatchObject({
      offline: false,
      latency: 400,
    });
    expect(resolveCdpNetworkConditions({ ...mobile, networkPreset: "offline" })).toEqual({
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
  });

  it("scores project review audits accurately for runtime, overflow, tap target, and a11y defects", () => {
    const cleanAudit = buildReviewAuditFromSamples({
      tabId: "t1",
      url: "https://localhost:3000",
      title: "App",
      consoleEntries: [],
      pageErrors: [],
      networkEntries: [],
      dom: {
        innerWidth: 390,
        innerHeight: 844,
        scrollWidth: 390,
        scrollHeight: 1200,
        overflowOffenders: [],
        smallTapTargets: [],
        brokenImages: [],
        lang: "en",
        missingAltImages: 0,
        unlabeledInputs: 0,
        unnamedButtons: 0,
        duplicateIdCount: 0,
        skippedHeadings: false,
      },
      performance: { lcpMs: 650, cls: 0.01 },
      seo: { title: "App", hasMobileViewport: true, h1Count: 1, canonical: "https://localhost:3000" },
    });
    expect(cleanAudit.summary.score).toBe(100);
    expect(cleanAudit.issues).toEqual([]);

    const brokenAudit = buildReviewAuditFromSamples({
      tabId: "t1",
      url: "https://localhost:3000",
      title: "",
      consoleEntries: [{ id: "c1", tabId: "t1", level: "error", text: "TypeError: x is null", timestamp: "2026-01-01" }],
      pageErrors: [{ id: "pe1", tabId: "t1", message: "Uncaught ReferenceError", url: "https://localhost:3000/app.js", line: 10, timestamp: "2026-01-01" }],
      networkEntries: [{ requestId: "n1", tabId: "t1", method: "GET", url: "https://localhost:3000/api", status: 500, startTime: 1, timestamp: "2026-01-01" }],
      dom: {
        innerWidth: 390,
        innerHeight: 844,
        scrollWidth: 460,
        scrollHeight: 1200,
        overflowOffenders: [{ selector: ".hero-banner", right: 460, width: 460 }],
        smallTapTargets: [{ selector: "button.tiny", width: 24, height: 24 }],
        brokenImages: [{ src: "https://localhost:3000/missing.png", alt: "hero" }],
        lang: null,
        missingAltImages: 2,
        unlabeledInputs: 1,
        unnamedButtons: 1,
        duplicateIdCount: 1,
        skippedHeadings: true,
      },
      performance: { lcpMs: 4200, cls: 0.31 },
      seo: { h1Count: 0 },
    });
    expect(brokenAudit.summary.score).toBeLessThan(60);
    expect(brokenAudit.issues.some((i) => i.title === "Horizontal Overflow Detected" && i.selector === ".hero-banner")).toBe(true);
    expect(brokenAudit.issues.some((i) => i.category === "runtime")).toBe(true);
    expect(brokenAudit.issues.some((i) => i.category === "network")).toBe(true);
    expect(brokenAudit.issues.some((i) => i.category === "a11y")).toBe(true);
  });

  it("tracks synthetic CDP input state and executes autonomous browserAgent with strict lock/unlock & abort", async () => {
    const cdp = new BrowserCdpBridge();
    expect(cdp.isSyntheticInputActive("tab-1")).toBe(false);

    const emitted: Array<{ event: string; payload: unknown }> = [];
    const dispatched: Array<{ action: string; params: Record<string, unknown> }> = [];
    const finishCalls: boolean[] = [];
    const runController = new AbortController();

    const fakeService = {
      cdp: {
        getConsole: () => [],
        getPageErrors: () => [],
        getNetwork: () => [],
      },
      getSettings: () => DEFAULT_BROWSER_SETTINGS,
      getTab: () => undefined,
      beginSubagentRun: async () => ({ tabId: "tab-agent-1", signal: runController.signal }),
      finishSubagentRun: (ok: boolean) => {
        finishCalls.push(ok);
      },
    } as unknown as BrowserService;

    const fakeHostRuntime = {
      state: {
        modelRuntime: {},
        model: { id: "test-model", provider: "test" },
        cwd: process.cwd(),
        session: { sessionId: "parent-1", thinkingLevel: "medium" },
      },
      piHome: () => tmpdir(),
      emitRendererEvent: (event: string, payload: unknown) => {
        emitted.push({ event, payload });
      },
    };

    const progressUpdates: string[] = [];
    const result = await runBrowserSubagentTask(
      {
        goal: "Verify header layout on localhost:3000",
        url: "http://localhost:3000",
        runAudit: true,
        captureFinalScreenshot: true,
      },
      undefined,
      (text) => progressUpdates.push(text),
      {
        getBrowserService: () => fakeService,
        getHostRuntime: () => fakeHostRuntime as never,
        dispatcher: async (action, params) => {
          dispatched.push({ action, params });
          if (action === "browser_screenshot") {
            return { ok: true, savedPath: "shot.png" };
          }
          if (action === "browser_review_audit") {
            return { ok: true, score: 96, summary: "Looks solid" };
          }
          return { ok: true };
        },
        sessionFactory: (async (opts: { customTools?: Array<{ name: string; execute: (id: string, p: Record<string, unknown>) => Promise<unknown> }> }) => {
          let listener: ((ev: unknown) => void) | undefined;
          return {
            session: {
              state: { messages: [] },
              subscribe(cb: (ev: unknown) => void) {
                listener = cb;
                return () => {
                  listener = undefined;
                };
              },
              async prompt() {
                listener?.({ type: "message_update", assistantMessageEvent: { type: "thinking_delta", delta: "Checking DOM first." } });
                listener?.({ type: "tool_execution_start", toolName: "browser_get_styles", args: { selector: "header" } });
                await opts.customTools?.find((t) => t.name === "browser_get_styles")?.execute("t-1", { selector: "header" });
                listener?.({ type: "tool_execution_end", toolName: "browser_get_styles", isError: false });
                listener?.({ type: "message_update", assistantMessageEvent: { type: "text_delta", delta: "Header alignment verified." } });
              },
              async abort() {},
              async dispose() {},
            },
          } as never;
        }) as never,
      },
    );

    expect(result.ok).toBe(true);
    expect(result.tabId).toBe("tab-agent-1");
    expect(result.reasoningExcerpt).toContain("Checking DOM first.");
    expect(result.summary).toBe("Header alignment verified.");
    expect(result.screenshotPath).toBe("shot.png");
    expect(result.auditSummary).toEqual({ ok: true, score: 96, summary: "Looks solid" });
    expect(result.steps).toEqual([{ tool: "browser_get_styles", status: "completed", summary: "header" }]);
    expect(finishCalls).toEqual([true]);
    expect(progressUpdates.some((p) => p.includes("Checking DOM first."))).toBe(true);
    expect(dispatched.map((d) => d.action)).toEqual([
      "browser_navigate",
      "browser_get_styles",
      "browser_review_audit",
      "browser_screenshot",
    ]);
    expect(emitted.map((e) => (e.payload as { phase: string }).phase)).toEqual(["spawned", "finished"]);

    // Verify Stop/abort propagation unlocks with ok=false and aborted=true
    const abortController = new AbortController();
    const abortedFinish: boolean[] = [];
    const abortedRes = await runBrowserSubagentTask(
      { goal: "Long check" },
      abortController.signal,
      undefined,
      {
        getBrowserService: () => ({
          ...fakeService,
          beginSubagentRun: async () => ({ tabId: "tab-agent-2", signal: new AbortController().signal }),
          finishSubagentRun: (okFlag: boolean) => abortedFinish.push(okFlag),
        }) as unknown as BrowserService,
        getHostRuntime: () => fakeHostRuntime as never,
        dispatcher: async () => ({ ok: true }),
        sessionFactory: (async () => ({
          session: {
            state: { messages: [] },
            subscribe: () => () => {},
            async prompt() {
              abortController.abort();
            },
            async abort() {},
            async dispose() {},
          },
        }) as never) as never,
      },
    );
    expect(abortedRes.aborted).toBe(true);
    expect(abortedRes.ok).toBe(false);
    expect(abortedFinish).toEqual([false]);
  });

  it("dispatches CDP modifier combos, mouseWheel scroll, source-code CDP tools, unconditional overlay hide, and non-blocking human gates", async () => {
    const cdpCalls: Array<{ cmd: string; params?: Record<string, unknown> }> = [];
    const fakeWc = {
      isDestroyed: () => false,
      getURL: () => "https://example.test/#docs",
      getTitle: () => "Example Docs",
      once: () => {},
      debugger: {
        isAttached: () => true,
        on: () => {},
        removeListener: () => {},
        detach: () => {},
        sendCommand: async (cmd: string, params?: Record<string, unknown>) => {
          cdpCalls.push({ cmd, params });
          if (cmd === "DOM.getDocument") return { root: { nodeId: 10 } };
          if (cmd === "DOM.getOuterHTML") return { outerHTML: "<!doctype html><html><body>Hello</body></html>" };
          if (cmd === "Page.getResourceTree") {
            return {
              frameTree: {
                frame: { id: "frame-1" },
                resources: [{ url: "https://example.test/app.js", type: "Script", mimeType: "application/javascript" }],
              },
            };
          }
          if (cmd === "Page.getResourceContent") {
            return { content: "const k = 'sk-abcdefghijklmno1234'; console.log('hi');", base64Encoded: false };
          }
          if (cmd === "Runtime.evaluate") {
            return {
              result: {
                value: {
                  title: "Captcha Check",
                  viewport: { width: 400, height: 600, scrollX: 0, scrollY: 0, scrollHeight: 600 },
                  elements: [],
                  textExcerpt: "Please verify you are human",
                  hasCaptchaFrame: true,
                  hasPaymentForm: false,
                  hasOtpForm: false,
                },
              },
            };
          }
          return {};
        },
      },
    } as unknown as Electron.WebContents;

    const cdp = new BrowserCdpBridge();
    await cdp.pressKey("t1", fakeWc, "Control+a");
    expect(cdpCalls.find((c) => c.cmd === "Input.dispatchKeyEvent")?.params).toMatchObject({
      key: "a",
      modifiers: 2,
    });

    await cdp.dispatchMouseWheel("t1", fakeWc, 150, 220, 0, 320);
    expect(cdpCalls.find((c) => c.cmd === "Input.dispatchMouseEvent" && c.params?.type === "mouseWheel")?.params).toMatchObject({
      x: 150,
      y: 220,
      deltaX: 0,
      deltaY: 320,
    });

    const pageSrc = await getPageSourceCdp(cdp, "t1", fakeWc, 5000);
    expect(pageSrc.source).toContain("<html><body>Hello</body></html>");

    const resList = await listPageResourcesCdp(cdp, "t1", fakeWc);
    expect(resList.resources[0]?.url).toBe("https://example.test/app.js");

    const resContent = await getResourceContentCdp(cdp, "t1", fakeWc, "https://example.test/app.js");
    expect(resContent.content).toContain("[REDACTED]");
    expect(resContent.content).toContain("console.log('hi')");

    // Unconditional hide on BrowserLockOverlay even when Electron reports isVisible() === false
    let hideCalled = 0;
    const overlay = new BrowserLockOverlay(() => {});
    (overlay as unknown as { win: unknown }).win = {
      isDestroyed: () => false,
      isVisible: () => false,
      hide: () => {
        hideCalled += 1;
      },
      webContents: { executeJavaScript: async () => undefined },
    };
    overlay.hide();
    expect(hideCalled).toBe(1);

    // Human gate in browser_get_snapshot must report blockerDetected without deadlocking pauseAgent()
    let pausedCalls = 0;
    const snapRes = await browserGetSnapshot(
      {
        cdp,
        waitIfPausedOrAborted: async () => {},
        beginAgentStep: () => {},
        completeAgentStep: () => {},
        assertAgentTabAuthorized: () => {},
        pauseAgent: () => {
          pausedCalls += 1;
        },
        getTab: () => ({ state: { tabId: "t1", profile: "agent" }, view: { webContents: fakeWc } }),
      } as unknown as BrowserService,
      { tabId: "t1" },
    );
    expect(pausedCalls).toBe(0);
    expect(snapRes.requiresUserAction).toBe(true);
    expect(snapRes.blockerDetected).toBeTruthy();
  });
});

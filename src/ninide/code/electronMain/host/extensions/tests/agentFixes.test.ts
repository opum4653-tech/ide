/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import ninIDEWebTools, { parseDuckDuckGoHtmlResults } from "../webTools";
import { coreToolsForMode } from "../router/catalog";
import { runSearchSubagentQuery } from "../../subagents/search";
import { defaultAgentWorkspaceDir } from "../../hostModules/core/hostPaths";
import { evaluateFilesystemCapabilityPolicy } from "../../hostModules/surface/filesystemCapabilityPolicy";
import { getInitialisationPromise, init, installInitOrchestration, __resetInitOrchestrationForTest } from "../../hostModules/core/initOrchestration";
import { getInitialisationPromise as getLifecycleInitPromise } from "../../hostModules/core/lifecycle";
import { safeName, within } from "../../piResources/shared";
import { __resetUiRequestResolverForTest, installUiRequestResolver, resolveUiRequest } from "../../hostModules/core/uiRequestResolver";
import { createDefaultAgentHostState } from "../../hostModules/core/defaultState";
import { HarnessServer } from "../../../harness/harnessServer";
import { buildAgentBrainSections } from "../context/modelPrompts";
import { createSubagentResourceLoader, installPresetHelpers, __resetPresetHelpersForTest } from "../../hostModules/agent/presetHelpers";
import { attachHostCoreAudit, auditBridgeState, auditAppendViaBridge, resetAgentAuditBridge } from "../../bridges/agentAuditBridge";
import { getToolAccessLevel } from "../toolSafety";
import { workspaceKey } from "../../../memory/memoryStore";
import { getBackgroundSummarizer } from "../context/compaction";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("Agent audit fixes", () => {
  it("parses real organic HTML search results and sets web tools to parallel", () => {
    const html = `
      <div class="result">
        <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Freact.dev%2Freference">React Reference Docs</a>
        <a class="result__snippet">Official API docs for React hooks &amp; components.</a>
      </div>
    `;
    const parsed = parseDuckDuckGoHtmlResults(html, 5);
    expect(parsed).toEqual([
      {
        title: "React Reference Docs",
        snippet: "Official API docs for React hooks & components.",
        url: "https://react.dev/reference",
      },
    ]);

    const tools = new Map<string, { executionMode?: string }>();
    const fakePi = {
      registerTool(def: { name: string; executionMode?: string }) {
        tools.set(def.name, def);
      },
    } as unknown as ExtensionAPI;
    ninIDEWebTools()(fakePi);
    expect(tools.get("web_search")?.executionMode).toBe("parallel");
    expect(tools.get("web_fetch")?.executionMode).toBe("parallel");
  });

  it("routes web search/fetch directly and delegates Chromium automation via browserAgent sub-agent", () => {
    const agentTools = coreToolsForMode("agent");
    expect(agentTools).toContain("web_search");
    expect(agentTools).toContain("web_fetch");
    expect(agentTools).toContain("browserAgent");
    expect(agentTools).not.toContain("browser_navigate");
    expect(agentTools).not.toContain("browser_get_snapshot");
    expect(agentTools).toContain("fsStat");

    const debugTools = coreToolsForMode("debug");
    expect(debugTools).toContain("browserAgent");
    const brainText = buildAgentBrainSections({ mode: "agent", cwd: process.cwd() }).join("\n");
    expect(brainText).toContain("browserAgent");
    expect(brainText).toContain("docs/uiRules.md");
  });

  it("scans multiple subdirectories concurrently in searchSubagent", async () => {
    const root = mkdtempSync(join(tmpdir(), "ninide-subsearch-"));
    tempDirs.push(root);
    mkdirSync(join(root, "modA"), { recursive: true });
    mkdirSync(join(root, "modB"), { recursive: true });
    writeFileSync(join(root, "modA", "alpha.ts"), "export const uniqueSignalToken = 1;\n", "utf8");
    writeFileSync(join(root, "modB", "beta.ts"), "export const uniqueSignalToken = 2;\n", "utf8");

    const res = await runSearchSubagentQuery(root, "uniqueSignalToken", undefined, 10, ["modA", "modB"]);
    expect(res.matches.length).toBe(2);
    expect(res.files).toContain("modA/alpha.ts");
    expect(res.files).toContain("modB/beta.ts");
  });

  it("uses neutral ~/.ninide/agent/workspace default CWD instead of process.cwd()", () => {
    const defDir = defaultAgentWorkspaceDir();
    expect(defDir.replace(/\\/g, "/")).toMatch(/\/\.ninide\/agent\/workspace$/);
    expect(defDir).not.toBe(process.cwd());
  });

  it("evaluates filesystem capability policy cleanly in pure TS without missing .mjs module", () => {
    expect(evaluateFilesystemCapabilityPolicy({})).toEqual({
      allowed: false,
      reason: "disabled-by-policy",
      source: "default",
    });
    expect(evaluateFilesystemCapabilityPolicy({ manifestPolicy: "workspace-rw" })).toEqual({
      allowed: true,
      reason: "enabled-by-manifest",
      source: "manifest",
    });
  });

  it("shares a single initialisationPromise between initOrchestration and lifecycle", async () => {
    __resetInitOrchestrationForTest();
    let release!: () => void;
    installInitOrchestration({
      initialize: () => new Promise<void>((r) => { release = r; }),
      enqueueLifecycle: (op) => op(),
    });
    const p = init();
    expect(getInitialisationPromise()).toBe(p);
    expect(getLifecycleInitPromise()).toBe(p);
    release();
    await p;
    expect(getInitialisationPromise()).toBeNull();
    expect(getLifecycleInitPromise()).toBeNull();
  });

  it("enforces Windows within/safeName checks, fail-closed HarnessServer auth, and single allow without session leak", async () => {
    expect(() => safeName(".")).toThrow("invalid resource name");
    expect(() => safeName("..")).toThrow("invalid resource name");
    expect(safeName("alpha")).toBe("alpha");
    const root = mkdtempSync(join(tmpdir(), "ninide-within-"));
    tempDirs.push(root);
    expect(within(root, join(root, "sub", "file.txt"))).toBe(join(root, "sub", "file.txt"));
    expect(() => within(root, join(root, "..", "escape.txt"))).toThrow();

    __resetUiRequestResolverForTest();
    const state = createDefaultAgentHostState();
    let persisted: any[] = [];
    installUiRequestResolver({
      state,
      emitPluginEvent: () => {},
      emitRendererEvent: () => {},
      permissionReadRules: async () => [...persisted],
      permissionWriteRules: async (rules) => { persisted = [...rules]; },
    });
    state.pendingUiRequests.set("req-once", {
      kind: "permission",
      sessionId: "s-1",
      permission: { toolName: "bash", pattern: "echo hi" },
      resolve: () => {},
    });
    expect(resolveUiRequest("req-once", { decision: "allow" } as never)).toBe(true);
    expect(state.hookPermissionSessionRules.get("s-1")).toBeUndefined();

    const server = new HarnessServer({
      host: "127.0.0.1",
      port: 0,
      agent: {
        onEvent: () => () => {},
        onPluginEvent: () => () => {},
        pluginEvents: () => [],
        resolveUiRequest: () => false,
      },
      dispatchRpc: async () => ({ ok: true, value: null }),
    });
    const addr = await server.start();
    try {
      expect(addr.token).toBeTruthy();
      const unauth = await fetch(`${addr.baseUrl}/api/events.mux`);
      expect(unauth.status).toBe(401);
      const queryTokenRejected = await fetch(`${addr.baseUrl}/api/events.mux?token=${addr.token}`);
      expect(queryTokenRejected.status).toBe(401);
      const controller = new AbortController();
      const headerAuth = await fetch(`${addr.baseUrl}/api/events.mux`, {
        headers: { authorization: `Bearer ${addr.token}` },
        signal: controller.signal,
      });
      expect(headerAuth.status).toBe(200);
      controller.abort();
    } finally {
      await server.close();
    }
  });

  it("enforces searchSubagent confinement/regex guard, todoList safety, session compaction isolation, and neutral memory workspace", async () => {
    expect(getToolAccessLevel("todoList")).toBe("write");
    expect(getToolAccessLevel("codebaseSearch")).toBe("readonly");
    expect(getToolAccessLevel("searchSubagent")).toBe("readonly");
    expect(workspaceKey(undefined)).not.toBe(process.cwd());
    expect(getBackgroundSummarizer("C:/repo", "s1")).not.toBe(getBackgroundSummarizer("C:/repo", "s2"));

    const root = mkdtempSync(join(tmpdir(), "ninide-subsec-"));
    tempDirs.push(root);
    await expect(runSearchSubagentQuery(root, "q", undefined, 10, ["../outside"])).rejects.toThrow(/escapes/i);
    await expect(runSearchSubagentQuery(root, "q", "[invalid(")).rejects.toThrow(/Invalid search regex/i);
  });

  it("removes fixed tool-count caps from brain prompts and equips subagent loader with extensions", async () => {
    const prompt = buildAgentBrainSections({
      mode: "agent",
      modelId: "deepseek/deepseek-v4.1-flash:free",
      activeTools: ["read", "edit", "multiEdit"],
      cwd: "C:/repo",
    }).join("\n");
    expect(prompt).not.toMatch(/\b5-10\b|\b5-8\b|up to 10|2-tool habit|rather than 2/i);
    expect(prompt).toContain("parallel_tool_calls: true");

    __resetPresetHelpersForTest();
    const state = createDefaultAgentHostState();
    installPresetHelpers({ state, piHome: () => tmpdir() });
    const loader = await createSubagentResourceLoader(tmpdir());
    expect(loader).toBeDefined();
    expect(loader!.getExtensions().extensions.length).toBeGreaterThan(0);
    __resetPresetHelpersForTest();

    resetAgentAuditBridge();
    attachHostCoreAudit({ call: async () => { throw new Error("boom"); } } as never);
    await auditAppendViaBridge({ kind: "tool", outcome: "info", action: "test" });
    expect(auditBridgeState().inBackoff).toBe(true);
    expect(auditBridgeState().available).toBe(false);
    resetAgentAuditBridge();
  });
});

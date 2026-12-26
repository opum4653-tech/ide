/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { product } from "@app/product";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import appWebTools, { parseDuckDuckGoHtmlResults } from "../../../node/tools/browser/webTools";
import { coreToolsForMode } from "../../../node/tools/router/catalog";
import { runSearchSubagentQuery } from "../../../node/subagents/search/runtimeIndex";
import { defaultAgentWorkspaceDir } from "../../../node/host/core/hostPaths";
import { evaluateFilesystemCapabilityPolicy } from "../../../../../code/electronMain/host/plugins/surface/filesystemCapabilityPolicy";
import { getInitialisationPromise, init, installInitOrchestration, __resetInitOrchestrationForTest } from "../../../node/host/core/initOrchestration";
import { getInitialisationPromise as getLifecycleInitPromise } from "../../../node/host/core/lifecycle";
import { safeName, within } from "../../../../../code/electronMain/host/ninsorAgentResources/shared";
import { __resetUiRequestResolverForTest, installUiRequestResolver, resolveUiRequest } from "../../../node/host/core/uiRequestResolver";
import { createDefaultAgentHostState } from "../../../node/host/core/defaultState";
import { HarnessServer } from "../../../../../code/electronMain/harness/harnessServer";
import { buildAgentBrainSections } from "../../../../../code/electronMain/host/context/modelPrompts";
import { createSubagentResourceLoader, installPresetHelpers, __resetPresetHelpersForTest } from "../../../node/host/presetHelpers";
import { getToolAccessLevel } from "../../../node/tools/common/toolSafety";
import { workspaceKey } from "../../../../../code/electronMain/memory/memoryStore";
import { getBackgroundSummarizer } from "../../../../../code/electronMain/host/context/compaction";
import { configureNinsorExtensions, installNinsorExtensionConfigure, __resetNinsorExtensionConfigureForTest } from "../../../../../code/electronMain/host/plugins/ninsorAgentExtensionConfigure";
import { resetAgentRuntimeConfigCacheForTest, updateAgentRuntimeConfig } from "../../../node/host/core/agentRuntimeConfig";
import { evaluateRuntimeToolPolicy } from "../../../node/host/core/agentRuntimePolicy";
import { installHookPermission, requestHookPermission } from "../../../../../code/electronMain/host/permissions/hookPermission";
import { resetExecutionScopeCacheForTest, setSessionExecutionScope } from "../../../../../code/electronMain/host/core/executionScope";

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
    appWebTools()(fakePi);
    expect(tools.get("web_search")?.executionMode).toBe("parallel");
    expect(tools.get("web_fetch")?.executionMode).toBe("parallel");
  });

  it("keeps core static toolset focused with batch reading, repo map, taskManage, artifacts, and hybrid search while routing extra packs via toolSearch", () => {
    const agentTools = coreToolsForMode("agent");
    expect(agentTools.length).toBeLessThanOrEqual(24);
    expect(agentTools).toContain("readBatch");
    expect(agentTools).toContain("codebaseSearch");
    expect(agentTools).toContain("workspace_repomap");
    expect(agentTools).toContain("searchSubagent");
    expect(agentTools).toContain("impactAnalysis");
    expect(agentTools).toContain("astOutline");
    expect(agentTools).toContain("taskManage");
    expect(agentTools).toContain("artWrite");
    expect(agentTools).toContain("artRead");
    expect(agentTools).toContain("toolSearch");
    expect(agentTools).not.toContain("web_search");
    expect(agentTools).not.toContain("web_fetch");
    expect(agentTools).not.toContain("browserAgent");
    expect(agentTools).toContain("chromeAgent");
    expect(agentTools).toContain("externalBrowser");
    expect(agentTools).not.toContain("fsStat");

    const debugTools = coreToolsForMode("debug");
    expect(debugTools).toContain("externalBrowser");
    const brainText = buildAgentBrainSections({ mode: "agent", cwd: process.cwd() }).join("\n");
    expect(brainText).toContain("externalBrowser");
    expect(brainText).toContain("chromeAgent");
    expect(brainText).toContain("docs/uiRules.md");
  });

  it("scans multiple subdirectories concurrently in searchSubagent", async () => {
    const root = mkdtempSync(join(tmpdir(), "app-subsearch-"));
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

  it("uses neutral ~/<dataFolderName>/runtime/workspace default CWD instead of process.cwd()", () => {
    const defDir = defaultAgentWorkspaceDir();
    const escapedFolder = product.dataFolderName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    expect(defDir.replace(/\\/g, "/")).toMatch(new RegExp(`/${escapedFolder}/runtime/workspace$`));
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
    const root = mkdtempSync(join(tmpdir(), "app-within-"));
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

  it("enforces searchSubagent confinement/regex guard, taskManage safety, session compaction isolation, and neutral memory workspace", async () => {
    expect(getToolAccessLevel("taskManage")).toBe("write");
    expect(getToolAccessLevel("codebaseSearch")).toBe("readonly");
    expect(getToolAccessLevel("searchSubagent")).toBe("readonly");
    expect(workspaceKey(undefined)).not.toBe(process.cwd());
    expect(getBackgroundSummarizer("C:/repo", "s1")).not.toBe(getBackgroundSummarizer("C:/repo", "s2"));

    const root = mkdtempSync(join(tmpdir(), "app-subsec-"));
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
    installPresetHelpers({ state, ninsorAgentHome: () => tmpdir() });
    const loader = await createSubagentResourceLoader(tmpdir());
    expect(loader).toBeDefined();
    expect(loader!.getExtensions().extensions.length).toBeGreaterThan(0);
    __resetPresetHelpersForTest();
  });

  it("recreates CWD-bound built-in extension factories (readBatch, repomap, grep) when workspace CWD switches after startup", async () => {
    const repoA = mkdtempSync(join(tmpdir(), "app-cfg-a-"));
    const repoB = mkdtempSync(join(tmpdir(), "app-cfg-b-"));
    tempDirs.push(repoA, repoB);
    writeFileSync(join(repoB, "target.txt"), "hello from repoB", "utf8");

    const state = createDefaultAgentHostState();
    state.cwd = repoA;
    __resetNinsorExtensionConfigureForTest();
    installNinsorExtensionConfigure({
      state,
      emitPluginEvent: () => undefined,
      resolveProfileDirectory: () => tmpdir(),
    });
    configureNinsorExtensions([]);
    const fsFactoryA = state.ninsorAgentExtensionFactories.find((e) => e.name === "appFsTools")?.factory;
    const repoMapA = state.ninsorAgentExtensionFactories.find((e) => e.name === "app-repomap-tools")?.factory;
    expect(fsFactoryA).toBeDefined();
    expect(repoMapA).toBeDefined();

    // Switch workspace root to repoB and reconfigure
    state.cwd = repoB;
    configureNinsorExtensions([]);
    const fsFactoryB = state.ninsorAgentExtensionFactories.find((e) => e.name === "appFsTools")?.factory;
    const repoMapB = state.ninsorAgentExtensionFactories.find((e) => e.name === "app-repomap-tools")?.factory;
    expect(fsFactoryB).toBeDefined();
    expect(fsFactoryB).not.toBe(fsFactoryA);
    expect(repoMapB).not.toBe(repoMapA);

    let readBatchExec: ((id: string, p: Record<string, unknown>) => Promise<{ content: Array<{ type: string; text: string }> }>) | undefined;
    fsFactoryB!({
      registerTool(def: { name: string; execute: typeof readBatchExec }) {
        if (def.name === "readBatch") readBatchExec = def.execute;
      },
      on() {},
    } as unknown as ExtensionAPI);
    const res = await readBatchExec!("tc-b", { items: [{ path: join(repoB, "target.txt") }] });
    expect(res.content[0]?.text).toContain("hello from repoB");
    __resetNinsorExtensionConfigureForTest();
  });

  it("allows workspace readBatch without prompting, catches external items, and honors allow_session in ask runMode", async () => {
    const dir = mkdtempSync(join(tmpdir(), "app-perm-cfg-"));
    const repo = join(dir, "repo");
    const outside = join(dir, "outside.txt");
    mkdirSync(repo, { recursive: true });
    writeFileSync(join(repo, "inside.ts"), "export const ok = true;\n", "utf8");
    writeFileSync(outside, "external\n", "utf8");
    tempDirs.push(dir);

    resetAgentRuntimeConfigCacheForTest(join(dir, "runtime.sqlite"));
    resetExecutionScopeCacheForTest(join(dir, "scope.sqlite"));
    const cfg = updateAgentRuntimeConfig({ runMode: "ask", readAccess: "prompt" });

    expect(
      evaluateRuntimeToolPolicy("readBatch", { items: [{ path: "inside.ts" }] }, cfg, [repo]).action,
    ).toBe("allow");
    expect(
      evaluateRuntimeToolPolicy("readBatch", { items: [{ path: outside }] }, cfg, [repo]).action,
    ).toBe("ask");

    const state = createDefaultAgentHostState();
    state.cwd = repo;
    installHookPermission({
      state,
      emitPluginEvent: () => {},
      emitRendererEvent: () => {},
    });
    installUiRequestResolver({
      state,
      emitPluginEvent: () => {},
      emitRendererEvent: () => {},
      permissionReadRules: async () => [],
      permissionWriteRules: async () => {},
    });
    setSessionExecutionScope("sess-allow", "ask");
    state.pendingUiRequests.set("req-sess", {
      kind: "permission",
      sessionId: "sess-allow",
      permission: { toolName: "bash", pattern: "echo ok" },
      resolve: () => {},
    });
    expect(resolveUiRequest("req-sess", { decision: "allow_session" } as never)).toBe(true);
    await expect(
      requestHookPermission("Shell", "Run echo ok", {
        sessionId: "sess-allow",
        cwd: repo,
        toolName: "bash",
        pattern: "echo ok",
      }),
    ).resolves.toBe("allow");

    resetAgentRuntimeConfigCacheForTest(null);
    resetExecutionScopeCacheForTest(null);
    __resetUiRequestResolverForTest();
  });
});

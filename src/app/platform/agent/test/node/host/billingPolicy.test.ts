/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { configureAgentHost, resetAgentHost } from "../../../common/contracts/hostDeps";
import { createDefaultAgentHostState } from "../../../node/host/core/defaultState";
import { installAgentPrompt, prompt } from "../../../node/host/agentPrompt";
import {
  beginEnterpriseTurn,
  enforceEnterpriseMcpPolicy,
  finishEnterpriseTurn,
} from "../../../node/host/core/billingPolicy";

describe("Enterprise billing and runtime policy enforcement", () => {
  const prevResourceUrl = process.env.APP_CASDOOR_RESOURCE_API_URL;
  const prevAgentDir = process.env.APP_AGENT_DIR;
  const dirs: string[] = [];

  afterEach(() => {
    resetAgentHost();
    vi.restoreAllMocks();
    if (prevResourceUrl === undefined) delete process.env.APP_CASDOOR_RESOURCE_API_URL;
    else process.env.APP_CASDOOR_RESOURCE_API_URL = prevResourceUrl;
    if (prevAgentDir === undefined) delete process.env.APP_AGENT_DIR;
    else process.env.APP_AGENT_DIR = prevAgentDir;
    while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true });
  });

  function installBillingStub(overrides: {
    signedIn: boolean;
    assertRuntimePolicy?: (action: "model" | "prompt" | "mcp", target?: string) => Promise<unknown>;
    assertAiModelCapability?: (qualifiedModelId: string) => Promise<void>;
    reserveCredits?: (input: { model?: string; promptTokens: number; completionTokens: number; idempotencyKey: string; reason: string }) => Promise<unknown>;
    settleCredits?: (input: { reservationKey: string; amount: number; model?: string; promptTokens: number; completionTokens: number; reason: string }) => Promise<unknown>;
    releaseCredits?: (reservationKey: string) => Promise<unknown>;
    recordRuntimeUsage?: (totalTokens: number) => Promise<unknown>;
  }) {
    if (overrides.signedIn) {
      process.env.APP_CASDOOR_RESOURCE_API_URL = "https://gateway.app.example";
    } else {
      delete process.env.APP_CASDOOR_RESOURCE_API_URL;
    }
    const stubs = {
      isEnterpriseSignedIn: () => overrides.signedIn,
      countTextTokens: (text: string) => Math.max(1, Math.ceil(text.length / 4)),
      assertRuntimePolicy: vi.fn(overrides.assertRuntimePolicy ?? (async () => null)),
      assertAiModelCapability: vi.fn(overrides.assertAiModelCapability ?? (async () => {})),
      reserveCredits: vi.fn(overrides.reserveCredits ?? (async () => ({}))),
      settleCredits: vi.fn(overrides.settleCredits ?? (async () => ({}))),
      releaseCredits: vi.fn(overrides.releaseCredits ?? (async () => ({}))),
      recordRuntimeUsage: vi.fn(overrides.recordRuntimeUsage ?? (async () => null)),
    };
    configureAgentHost({ billing: stubs });
    return stubs;
  }

  it("allows unconfigured local BYOK turns without gateway credit calls", async () => {
    const stubs = installBillingStub({ signedIn: false });

    const reservation = await beginEnterpriseTurn({
      traceId: "tr-byok",
      providerId: "openai",
      modelId: "gpt-4o",
      promptText: "hello world",
      beforeTokens: { input: 0, output: 0, total: 0 },
    });

    expect(reservation.reserved).toBe(false);
    expect(stubs.assertRuntimePolicy).toHaveBeenCalledWith("prompt");
    expect(stubs.assertAiModelCapability).toHaveBeenCalledWith("openai/gpt-4o");
    expect(stubs.reserveCredits).not.toHaveBeenCalled();

    await finishEnterpriseTurn(reservation, {
      succeeded: true,
      afterTokens: { input: 10, output: 20, total: 30 },
    });
  });

  it("enforces MCP allowlist with parsed server name from mcp__<server>__<tool>", async () => {
    const stubs = installBillingStub({ signedIn: true });

    await enforceEnterpriseMcpPolicy("mcp__my_github__create_issue");
    expect(stubs.assertRuntimePolicy).toHaveBeenCalledWith("mcp", "my_github");
  });

  it("reserves and settles enterprise credits around agent prompt execution and releases on abort", async () => {
    const tmpDir = mkdtempSync(join(os.tmpdir(), "app-billing-"));
    dirs.push(tmpDir);
    process.env.APP_AGENT_DIR = tmpDir;

    const events: string[] = [];
    const stubs = installBillingStub({
      signedIn: true,
      assertRuntimePolicy: async (action, value) => {
        events.push(`policy:${action}:${value ?? ""}`);
        return null;
      },
      assertAiModelCapability: async (m) => {
        events.push(`capability:${m}`);
      },
      reserveCredits: async (input) => {
        events.push(`reserve:${input.idempotencyKey}:${input.model ?? ""}`);
        return {};
      },
      settleCredits: async (input) => {
        events.push(`settle:${input.reservationKey}:${input.amount}`);
        return {};
      },
      releaseCredits: async (key) => {
        events.push(`release:${key}`);
        return {};
      },
    });

    const state = createDefaultAgentHostState();
    let tokenTotal = 100;
    let shouldFail = false;
    state.session = {
      sessionId: "sess-1",
      model: { provider: "app-server", id: "app/pro", api: "openai-completions", baseUrl: "https://gw/v1" },
      getSessionStats: () => ({
        tokens: { input: tokenTotal, output: tokenTotal === 100 ? 0 : 40, cacheRead: 0, cacheWrite: 0, total: tokenTotal === 100 ? 100 : 190 },
      }),
      prompt: async () => {
        events.push("session.prompt");
        if (shouldFail) throw new Error("aborted by user");
        tokenTotal = 150;
      },
    } as never;
    state.extensionsBound = Promise.resolve();
    installAgentPrompt({
      state,
      emitPluginEvent: () => undefined,
      emitRendererEvent: () => undefined,
      publicQueueItems: () => [],
    });

    await prompt("implement feature", { traceId: "trace-ok", sessionId: "sess-1" });
    expect(events).toEqual([
      "policy:prompt:",
      "policy:model:app-server/app/pro",
      "capability:app-server/app/pro",
      "reserve:trace-ok:app/pro",
      "session.prompt",
      "settle:trace-ok:90",
    ]);
    expect(stubs.releaseCredits).not.toHaveBeenCalled();

    tokenTotal = 100;
    shouldFail = true;
    events.length = 0;
    await expect(prompt("fail early", { traceId: "trace-abort", sessionId: "sess-1" })).rejects.toThrow("aborted");
    expect(stubs.settleCredits).toHaveBeenCalledTimes(1);
    expect(stubs.releaseCredits).toHaveBeenCalledWith("trace-abort");
  });

  it("blocks prompt execution fail-closed when enterprise policy or reservation rejects", async () => {
    const tmpDir = mkdtempSync(join(os.tmpdir(), "app-billing-deny-"));
    dirs.push(tmpDir);
    process.env.APP_AGENT_DIR = tmpDir;

    const stubs = installBillingStub({
      signedIn: true,
      assertRuntimePolicy: async () => {
        throw new Error("Runtime policy denied action: prompt");
      },
    });
    const sessionPromptSpy = vi.fn();

    const state = createDefaultAgentHostState();
    state.session = {
      sessionId: "sess-deny",
      model: { provider: "app-server", id: "app/pro", api: "openai-completions", baseUrl: "https://gw/v1" },
      getSessionStats: () => ({ tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }),
      prompt: sessionPromptSpy,
    } as never;
    state.extensionsBound = Promise.resolve();
    installAgentPrompt({
      state,
      emitPluginEvent: () => undefined,
      emitRendererEvent: () => undefined,
      publicQueueItems: () => [],
    });

    await expect(prompt("blocked prompt", { traceId: "trace-deny", sessionId: "sess-deny" })).rejects.toThrow(
      "Runtime policy denied"
    );
    expect(stubs.reserveCredits).not.toHaveBeenCalled();
    expect(sessionPromptSpy).not.toHaveBeenCalled();
  });
});

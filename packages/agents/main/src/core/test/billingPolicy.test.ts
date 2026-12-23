/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { casdoorAuth } from "../../../../../../src/app/code/electronMain/casdoor/casdoorAuth";
import { casdoorResources } from "../../../../../../src/app/code/electronMain/casdoor/casdoorResources";
import { createDefaultAgentHostState } from "../defaultState";
import { installAgentPrompt, prompt } from "../../agentPrompt";
import {
  beginEnterpriseTurn,
  enforceEnterpriseMcpPolicy,
  finishEnterpriseTurn,
} from "../billingPolicy";

describe("Enterprise billing and runtime policy enforcement", () => {
  const prevResourceUrl = process.env.APP_CASDOOR_RESOURCE_API_URL;
  const prevAgentDir = process.env.APP_AGENT_DIR;
  const dirs: string[] = [];

  afterEach(() => {
    vi.restoreAllMocks();
    if (prevResourceUrl === undefined) delete process.env.APP_CASDOOR_RESOURCE_API_URL;
    else process.env.APP_CASDOOR_RESOURCE_API_URL = prevResourceUrl;
    if (prevAgentDir === undefined) delete process.env.APP_AGENT_DIR;
    else process.env.APP_AGENT_DIR = prevAgentDir;
    while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true });
  });

  function mockSignedInTenant(): void {
    process.env.APP_CASDOOR_RESOURCE_API_URL = "https://gateway.app.example";
    vi.spyOn(casdoorAuth, "status").mockReturnValue({
      status: "signed_in",
      config: { configured: true },
      identity: { subject: "user-1" },
      tenantContext: { activeTenantId: "tenant-1", availableTenantIds: ["tenant-1"] },
    } as unknown as ReturnType<typeof casdoorAuth.status>);
  }

  it("allows unconfigured local BYOK turns without gateway credit calls", async () => {
    delete process.env.APP_CASDOOR_RESOURCE_API_URL;
    vi.spyOn(casdoorAuth, "status").mockReturnValue({
      status: "configuration_needed",
      config: { configured: false },
      identity: null,
      tenantContext: { activeTenantId: undefined, availableTenantIds: [] },
    } as unknown as ReturnType<typeof casdoorAuth.status>);

    const reserveSpy = vi.spyOn(casdoorResources, "reserveCredits");
    const policySpy = vi.spyOn(casdoorResources, "assertRuntimePolicy").mockResolvedValue(null);
    const capSpy = vi.spyOn(casdoorResources, "assertAiModelCapability").mockResolvedValue();

    const reservation = await beginEnterpriseTurn({
      traceId: "tr-byok",
      providerId: "openai",
      modelId: "gpt-4o",
      promptText: "hello world",
      beforeTokens: { input: 0, output: 0, total: 0 },
    });

    expect(reservation.reserved).toBe(false);
    expect(policySpy).toHaveBeenCalledWith("prompt");
    expect(capSpy).toHaveBeenCalledWith("openai/gpt-4o");
    expect(reserveSpy).not.toHaveBeenCalled();

    await finishEnterpriseTurn(reservation, {
      succeeded: true,
      afterTokens: { input: 10, output: 20, total: 30 },
    });
  });

  it("enforces MCP allowlist with parsed server name from mcp__<server>__<tool>", async () => {
    mockSignedInTenant();
    const policySpy = vi.spyOn(casdoorResources, "assertRuntimePolicy").mockResolvedValue(null);

    await enforceEnterpriseMcpPolicy("mcp__my_github__create_issue");
    expect(policySpy).toHaveBeenCalledWith("mcp", "my_github");
  });

  it("reserves and settles enterprise credits around agent prompt execution and releases on abort", async () => {
    mockSignedInTenant();
    const tmpDir = mkdtempSync(join(os.tmpdir(), "app-billing-"));
    dirs.push(tmpDir);
    process.env.APP_AGENT_DIR = tmpDir;

    const events: string[] = [];
    vi.spyOn(casdoorResources, "assertRuntimePolicy").mockImplementation(async (action, value) => {
      events.push(`policy:${action}:${value ?? ""}`);
      return null;
    });
    vi.spyOn(casdoorResources, "assertAiModelCapability").mockImplementation(async (m) => {
      events.push(`capability:${m}`);
    });
    vi.spyOn(casdoorResources, "reserveCredits").mockImplementation(async (input) => {
      events.push(`reserve:${input.idempotencyKey}:${input.model ?? ""}`);
      return {} as Awaited<ReturnType<typeof casdoorResources.reserveCredits>>;
    });
    const settleSpy = vi.spyOn(casdoorResources, "settleCredits").mockImplementation(async (input) => {
      events.push(`settle:${input.reservationKey}:${input.amount}`);
      return {} as Awaited<ReturnType<typeof casdoorResources.settleCredits>>;
    });
    const releaseSpy = vi.spyOn(casdoorResources, "releaseCredits").mockImplementation(async (key) => {
      events.push(`release:${key}`);
      return {} as Awaited<ReturnType<typeof casdoorResources.releaseCredits>>;
    });
    vi.spyOn(casdoorResources, "recordRuntimeUsage").mockResolvedValue(null);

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
    expect(releaseSpy).not.toHaveBeenCalled();

    // Now test aborted zero-token failure releases reservation cleanly
    tokenTotal = 100;
    shouldFail = true;
    events.length = 0;
    await expect(prompt("fail early", { traceId: "trace-abort", sessionId: "sess-1" })).rejects.toThrow("aborted");
    expect(settleSpy).toHaveBeenCalledTimes(1);
    expect(releaseSpy).toHaveBeenCalledWith("trace-abort");
  });

  it("blocks prompt execution fail-closed when enterprise policy or reservation rejects", async () => {
    mockSignedInTenant();
    const tmpDir = mkdtempSync(join(os.tmpdir(), "app-billing-deny-"));
    dirs.push(tmpDir);
    process.env.APP_AGENT_DIR = tmpDir;

    vi.spyOn(casdoorResources, "assertRuntimePolicy").mockRejectedValue(
      new Error("Runtime policy denied action: prompt")
    );
    const reserveSpy = vi.spyOn(casdoorResources, "reserveCredits");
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
    expect(reserveSpy).not.toHaveBeenCalled();
    expect(sessionPromptSpy).not.toHaveBeenCalled();
  });
});

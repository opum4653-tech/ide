/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { afterEach, describe, expect, it, vi } from "vitest";
import type { Model } from "@earendil-works/pi-ai";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { createPiModelInvoker } from "../../../../brain/src/modelAdapter";
import { assertModelAllowedByLocalLock, resolveConfiguredModel, resolveRoleModel } from "../../../../../../src/app/code/electronMain/host/composition/modelRouting";
import { scrubSecretsFromValue } from "../../../../tools/src/guard/security/secretScrubber";
import * as runtimeConfigMod from "../agentRuntimeConfig";
import * as billingPolicyMod from "../billingPolicy";
import { casdoorResources } from "../../../../../../src/app/code/electronMain/casdoor/casdoorResources";
import { casdoorAuth } from "../../../../../../src/app/code/electronMain/casdoor/casdoorAuth";

afterEach(() => {
  vi.restoreAllMocks();
});

function fakeModel(provider: string, id: string): Model<any> {
  return {
    provider,
    id,
    name: `${provider}/${id}`,
    api: "openai-completions",
    baseUrl: "http://127.0.0.1:11434/v1",
    reasoning: false,
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 32000,
    maxTokens: 4096,
  } as Model<any>;
}

describe("P0.4 & P0.5 Privacy Lock, Secret Scrubbing, and Billing Lifecycle", () => {
  it("blocks all cloud providers and cloud fallbacks in modelRouting when localOnlyMode is enabled", async () => {
    vi.spyOn(runtimeConfigMod, "getAgentRuntimeConfig").mockReturnValue({
      ...runtimeConfigMod.getAgentRuntimeConfig(),
      localOnlyMode: true,
    });

    const cloudModel = fakeModel("openai", "gpt-4o");
    const fakeRuntime = {
      getModels: () => [cloudModel],
      getAvailable: async () => [cloudModel],
      find: () => cloudModel,
    } as unknown as ModelRuntime;

    await expect(resolveConfiguredModel(fakeRuntime, "openai/gpt-4o", "balanced", cloudModel)).rejects.toThrow(
      /Local-Only Privacy Lock/i,
    );
    await expect(resolveRoleModel(fakeRuntime, "browser", cloudModel)).rejects.toThrow(/Local-Only Privacy Lock/i);
    expect(() => assertModelAllowedByLocalLock({ provider: "anthropic", id: "claude-3-7-sonnet" })).toThrow(
      /Local-Only Privacy Lock/i,
    );
    expect(() => assertModelAllowedByLocalLock({ provider: "ollama", id: "qwen2.5-coder" })).not.toThrow();
  });

  it("scrubs secrets in messages/context and Brain modelAdapter, and runs reserve/settle/release", async () => {
    vi.spyOn(runtimeConfigMod, "getAgentRuntimeConfig").mockReturnValue({
      ...runtimeConfigMod.getAgentRuntimeConfig(),
      localOnlyMode: false,
      secretScrubberEnabled: true,
    });

    const scrubbedMessages = scrubSecretsFromValue([
      {
        role: "user",
        content: [{ type: "text", text: "Deploy with ghp_1234567890abcdefghijklmnopqrstuvwx99 and sk-ant-api03-secretsecretsecretsecret" }],
      },
    ]);
    expect(scrubbedMessages.redactedCount).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(scrubbedMessages.value)).not.toContain("ghp_1234567890abcdefghijklmnopqrstuvwx99");

    const beginSpy = vi.spyOn(billingPolicyMod, "beginEnterpriseTurn").mockResolvedValue({
      reservationKey: "res-1",
      providerId: "ollama",
      modelId: "qwen2.5",
      beforeTokens: { input: 0, output: 0, total: 0 },
      reserved: true,
      enterpriseSignedIn: true,
    });
    const finishSpy = vi.spyOn(billingPolicyMod, "finishEnterpriseTurn").mockResolvedValue();

    const localModel = fakeModel("ollama", "qwen2.5");
    let seenSystemPrompt = "";
    let seenUserPrompt = "";
    const fakeRuntime = {
      getModels: () => [localModel],
      getAvailable: async () => [localModel],
      completeSimple: async (_model: unknown, payload: { systemPrompt: string; messages: Array<{ content: string }> }) => {
        seenSystemPrompt = payload.systemPrompt;
        seenUserPrompt = payload.messages[0]?.content ?? "";
        return {
          role: "assistant",
          stopReason: "stop",
          content: [{ type: "text", text: "done" }],
          usage: { input: 10, output: 5, totalTokens: 15 },
        };
      },
    } as unknown as ModelRuntime;

    const invoker = createPiModelInvoker({
      getModelRuntime: () => fakeRuntime,
      getFallbackModel: () => localModel,
    });

    const out = await invoker({
      systemPrompt: "Sys token AKIAIOSFODNN7EXAMPLE",
      userPrompt: "User key sk-proj-1234567890abcdefghijklmnopqrstuv",
      role: "fast",
    });

    expect(out).toBe("done");
    expect(seenSystemPrompt).not.toContain("AKIAIOSFODNN7EXAMPLE");
    expect(seenUserPrompt).not.toContain("sk-proj-1234567890abcdefghijklmnopqrstuv");
    expect(beginSpy).toHaveBeenCalledTimes(1);
    expect(finishSpy).toHaveBeenCalledWith(
      expect.objectContaining({ reservationKey: "res-1" }),
      expect.objectContaining({ succeeded: true, afterTokens: { input: 10, output: 5, total: 15 } }),
    );
  });

  it("prevents duplicate settlement, releases on abort/error with 0 tokens, and aborts execution on reserve failure", async () => {
    const settleSpy = vi.spyOn(casdoorResources, "settleCredits").mockResolvedValue(undefined as never);
    const releaseSpy = vi.spyOn(casdoorResources, "releaseCredits").mockResolvedValue(undefined as never);
    const usageSpy = vi.spyOn(casdoorResources, "recordRuntimeUsage").mockResolvedValue(undefined as never);

    // Duplicate settlement prevention
    const resObj: billingPolicyMod.EnterpriseTurnReservation = {
      reservationKey: "dup-key",
      providerId: "app-server",
      modelId: "gpt-4o",
      beforeTokens: { input: 0, output: 0, total: 0 },
      reserved: true,
      enterpriseSignedIn: true,
    };
    await billingPolicyMod.finishEnterpriseTurn(resObj, { succeeded: true, afterTokens: { input: 10, output: 5, total: 15 } });
    await billingPolicyMod.finishEnterpriseTurn(resObj, { succeeded: true, afterTokens: { input: 10, output: 5, total: 15 } });
    expect(settleSpy).toHaveBeenCalledTimes(1);
    expect(usageSpy).toHaveBeenCalledTimes(1);

    // Release on aborted/0-token failure
    const abortedRes: billingPolicyMod.EnterpriseTurnReservation = {
      reservationKey: "abort-key",
      providerId: "app-server",
      modelId: "gpt-4o",
      beforeTokens: { input: 5, output: 5, total: 10 },
      reserved: true,
      enterpriseSignedIn: true,
    };
    await billingPolicyMod.finishEnterpriseTurn(abortedRes, { succeeded: false, afterTokens: { input: 5, output: 5, total: 10 } });
    expect(releaseSpy).toHaveBeenCalledWith("abort-key");

    // Reserve failure blocks completeSimple execution
    vi.spyOn(casdoorAuth, "status").mockReturnValue({
      config: { configured: true },
      status: "signed_in",
      tenantContext: { activeTenantId: "t1" },
    } as never);
    process.env.APP_CASDOOR_RESOURCE_API_URL = "http://127.0.0.1:9999";
    vi.spyOn(casdoorResources, "assertRuntimePolicy").mockResolvedValue(undefined as never);
    vi.spyOn(casdoorResources, "assertAiModelCapability").mockResolvedValue(undefined as never);
    vi.spyOn(casdoorResources, "reserveCredits").mockRejectedValue(new Error("Insufficient credits"));

    const serverModel = fakeModel("app-server", "gpt-4o");
    const completeSpy = vi.fn();
    const fakeRuntime = {
      getModels: () => [serverModel],
      getAvailable: async () => [serverModel],
      completeSimple: completeSpy,
    } as unknown as ModelRuntime;

    const invoker = createPiModelInvoker({
      getModelRuntime: () => fakeRuntime,
      getFallbackModel: () => serverModel,
    });
    await expect(invoker({ systemPrompt: "s", userPrompt: "u", role: "fast" })).rejects.toThrow(/Insufficient credits/);
    expect(completeSpy).not.toHaveBeenCalled();
    delete process.env.APP_CASDOOR_RESOURCE_API_URL;
  });
});

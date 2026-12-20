/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Api, AssistantMessage, Model } from "@earendil-works/pi-ai";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import {
  assertModelAllowedByLocalLock,
  resolveConfiguredModel,
  resolveRoleModel,
  type ModelRoutingRole,
} from "../composition/modelRouting";
import { getAgentRuntimeConfig } from "../mainAgent/core/agentRuntimeConfig";
import {
  beginEnterpriseTurn,
  finishEnterpriseTurn,
  type SessionTokenTotals,
} from "../mainAgent/core/billingPolicy";
import { scrubSecretsFromText } from "../tools/guard/secretScrubber";

export interface BrainCompletionRequest {
  systemPrompt: string;
  userPrompt: string;
  role?: ModelRoutingRole;
  modelSpec?: string;
  reasoningEffort?: "minimal" | "low" | "medium" | "high";
  timeoutMs?: number;
  signal?: AbortSignal;
}

export type BrainModelInvoker = (request: BrainCompletionRequest) => Promise<string>;

export function extractAssistantText(message: AssistantMessage): string {
  const parts = Array.isArray(message.content) ? message.content : [];
  return parts
    .filter((p): p is { type: "text"; text: string } => p.type === "text" && typeof p.text === "string")
    .map((p) => p.text)
    .join("");
}

export function createPiModelInvoker(deps: {
  getModelRuntime: () => ModelRuntime | null | undefined;
  getFallbackModel?: () => Model<Api> | undefined;
}): BrainModelInvoker {
  return async (request: BrainCompletionRequest): Promise<string> => {
    const runtime = deps.getModelRuntime();
    if (!runtime) {
      throw new Error("Brain model completion unavailable: ModelRuntime is not initialized.");
    }
    const fallback = deps.getFallbackModel?.();
    const effectiveRole = request.role ?? "fast";
    const model = request.modelSpec
      ? await resolveConfiguredModel(runtime, request.modelSpec, "balanced", fallback)
      : await resolveRoleModel(runtime, effectiveRole, fallback);

    if (!model) {
      throw new Error("Brain model completion unavailable: no configured model resolved.");
    }
    assertModelAllowedByLocalLock(model as { provider?: string; id?: string });

    const cfg = getAgentRuntimeConfig();
    const systemPrompt = cfg.secretScrubberEnabled
      ? scrubSecretsFromText(request.systemPrompt, cfg.customSecretPatterns).text
      : request.systemPrompt;
    const userPrompt = cfg.secretScrubberEnabled
      ? scrubSecretsFromText(request.userPrompt, cfg.customSecretPatterns).text
      : request.userPrompt;

    const beforeTokens: SessionTokenTotals = { input: 0, output: 0, total: 0 };
    const reservation = await beginEnterpriseTurn({
      traceId: `brain-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      providerId: (model as { provider?: string }).provider,
      modelId: (model as { id?: string }).id,
      promptText: userPrompt,
      beforeTokens,
    });

    const timeoutMs = request.timeoutMs ?? (effectiveRole === "fast" ? 45_000 : 120_000);
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const effectiveSignal = request.signal
      ? AbortSignal.any([request.signal, timeoutSignal])
      : timeoutSignal;

    let succeeded = false;
    let afterTokens: SessionTokenTotals = beforeTokens;
    try {
      const reasoningOpt = request.reasoningEffort ?? (effectiveRole === "fast" ? "minimal" : undefined);
      const response = await runtime.completeSimple(
        model,
        {
          systemPrompt,
          messages: [
            {
              role: "user",
              content: userPrompt,
              timestamp: Date.now(),
            },
          ],
        },
        {
          signal: effectiveSignal,
          ...(reasoningOpt ? { reasoning: reasoningOpt } : {}),
        },
      );

      const u = (response as { usage?: { input?: number; output?: number; totalTokens?: number } }).usage;
      const input = Number(u?.input ?? 0) || 0;
      const output = Number(u?.output ?? 0) || 0;
      const total = Number(u?.totalTokens ?? input + output) || input + output;
      afterTokens = { input, output, total };

      if (response.stopReason === "error" || response.stopReason === "aborted") {
        throw new Error(response.errorMessage || `Model call stopped with reason: ${response.stopReason}`);
      }
      succeeded = true;
      return extractAssistantText(response);
    } finally {
      await finishEnterpriseTurn(reservation, {
        succeeded,
        afterTokens,
      }).catch(() => {});
    }
  };
}

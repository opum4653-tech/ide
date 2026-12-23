/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Api, AssistantMessage, Model } from "@earendil-works/pi-ai";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import {
  assertModelAllowedByLocalLock,
  resolveAlternateModel,
  resolveConfiguredModel,
  resolveRoleModel,
  type ModelRoutingRole,
} from "../../../../src/app/code/electronMain/host/composition/modelRouting";
import { getAgentRuntimeConfig } from "../../main/src/core/agentRuntimeConfig";
import {
  beginEnterpriseTurn,
  finishEnterpriseTurn,
  type SessionTokenTotals,
} from "../../main/src/core/billingPolicy";
import { scrubSecretsFromText } from "../../tools/src/guard/security/secretScrubber";
import { readAgentDefaults } from "../../../../src/app/code/electronMain/host/piResources/config";
import { assessTaskComplexity } from "./routing/complexityRouter";
import { recordBrainEvent } from "./observability/spanTracer";

export interface BrainCompletionRequest {
  systemPrompt: string;
  userPrompt: string;
  role?: ModelRoutingRole;
  modelSpec?: string;
  reasoningEffort?: "minimal" | "low" | "medium" | "high";
  /** Ask for a second opinion from a different configured model when one exists. */
  preferDistinctModel?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export type BrainModelInvoker = (request: BrainCompletionRequest) => Promise<string>;

/** Provider-side failures only. Billing, policy, privacy and abort errors must never fail over. */
const FAILOVER_ERROR_RE =
  /(\b(?:429|500|502|503|504|529)\b|overload|rate.?limit|too many requests|connection (?:reset|refused|closed)|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EPIPE|socket hang up|network error|temporar(?:ily|y) unavailable|service unavailable)/i;
const NON_FAILOVER_ERROR_RE =
  /(insufficient credit|billing|quota exceeded|budget|policy|local-only|privacy|not allowed|blocked|unauthori[sz]ed|invalid api key|authentication|abort)/i;

export function isFailoverEligibleError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err ?? "");
  if (!message.trim()) return false;
  if (NON_FAILOVER_ERROR_RE.test(message)) return false;
  return FAILOVER_ERROR_RE.test(message);
}

export function extractAssistantText(message: AssistantMessage): string {
  const parts = Array.isArray(message.content) ? message.content : [];
  return parts
    .filter((p): p is { type: "text"; text: string } => p.type === "text" && typeof p.text === "string")
    .map((p) => p.text)
    .join("");
}

function modelKey(model: Model<Api> | undefined): string {
  if (!model) return "";
  return `${(model as { provider?: string }).provider ?? ""}/${(model as { id?: string }).id ?? ""}`;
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
    const assessment = assessTaskComplexity(request.userPrompt);
    const autoTier = await readAgentDefaults()
      .then((defaults) => defaults?.autoModeEnabled === true)
      .catch(() => false);
    const autoStrategy = autoTier
      ? effectiveRole === "fast"
        ? "speed"
        : assessment.strategy
      : undefined;
    let model = request.modelSpec
      ? await resolveConfiguredModel(runtime, request.modelSpec, "balanced", fallback)
      : await resolveRoleModel(runtime, effectiveRole, fallback, autoStrategy);
    if (request.preferDistinctModel && !request.modelSpec && model) {
      const alternate = await resolveAlternateModel(
        runtime,
        { provider: (model as { provider?: string }).provider, id: (model as { id?: string }).id },
        "quality",
        fallback,
      ).catch(() => undefined);
      if (alternate) model = alternate;
    }
    if (autoTier) {
      recordBrainEvent("debug", `Brain auto-tier routing: ${assessment.tier} (${assessment.strategy})`, {
        data: { role: effectiveRole, signals: assessment.signals.join(","), score: assessment.score },
      });
    }

    if (!model) {
      throw new Error("Brain model completion unavailable: no configured model resolved.");
    }

    const cfg = getAgentRuntimeConfig();
    const systemPrompt = cfg.secretScrubberEnabled
      ? scrubSecretsFromText(request.systemPrompt, cfg.customSecretPatterns).text
      : request.systemPrompt;
    const userPrompt = cfg.secretScrubberEnabled
      ? scrubSecretsFromText(request.userPrompt, cfg.customSecretPatterns).text
      : request.userPrompt;

    const envFast = Number(process.env.NINIDE_BRAIN_FAST_TIMEOUT_MS);
    const envDefault = Number(process.env.NINIDE_BRAIN_TIMEOUT_MS);
    const defaultTimeout = effectiveRole === "fast"
      ? (Number.isFinite(envFast) && envFast > 0 ? envFast : 45_000)
      : (Number.isFinite(envDefault) && envDefault > 0 ? envDefault : 120_000);
    const timeoutMs = request.timeoutMs ?? defaultTimeout;
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const effectiveSignal = request.signal
      ? AbortSignal.any([request.signal, timeoutSignal])
      : timeoutSignal;
    const reasoningOpt =
      request.reasoningEffort ?? (effectiveRole === "fast" ? "minimal" : autoTier ? assessment.effort : undefined);

    const runOn = async (target: Model<Api>): Promise<string> => {
      assertModelAllowedByLocalLock(target as { provider?: string; id?: string });
      const beforeTokens: SessionTokenTotals = { input: 0, output: 0, total: 0 };
      const reservation = await beginEnterpriseTurn({
        traceId: `brain-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        providerId: (target as { provider?: string }).provider,
        modelId: (target as { id?: string }).id,
        promptText: userPrompt,
        beforeTokens,
      });
      let succeeded = false;
      let afterTokens: SessionTokenTotals = beforeTokens;
      try {
        const response = await runtime.completeSimple(
          target,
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
        await finishEnterpriseTurn(reservation, { succeeded, afterTokens }).catch(() => {});
      }
    };

    try {
      return await runOn(model);
    } catch (err) {
      if (request.modelSpec || !isFailoverEligibleError(err)) throw err;
      const alternate = await resolveAlternateModel(
        runtime,
        { provider: (model as { provider?: string }).provider, id: (model as { id?: string }).id },
        autoTier ? "balanced" : "quality",
        fallback,
      ).catch(() => undefined);
      if (!alternate || modelKey(alternate) === modelKey(model)) throw err;
      recordBrainEvent("warn", "Brain model call failed; retrying on a second configured model", {
        data: {
          failedModel: modelKey(model),
          retryModel: modelKey(alternate),
          error: err instanceof Error ? err.message : String(err),
        },
      });
      return runOn(alternate);
    }
  };
}

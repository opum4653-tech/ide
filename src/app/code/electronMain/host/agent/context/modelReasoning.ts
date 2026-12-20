/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AppThinkingLevel } from "../../../ipc/validation";

const REASONING_MODEL_ID_RE =
  /(?:deepseek|reasoner|thinking|\br1\b|[-/]r1\b|\bo1\b|\bo3\b|\bo4\b|gpt-5|claude[-_.]?(?:3[-_.]?7|4|sonnet[-_.]?4|opus[-_.]?4|haiku[-_.]?4)|gemini[-_.]?(?:2\.5|3|4)|qwen[-_.]?3|qwq|glm[-_.]?(?:4\.5|4\.6|5)|minimax[-_.]?m)/i;

const NON_REASONING_MODEL_RE =
  /(?:gpt-3\.5|gpt-4o-mini|gpt-4o(?:-\d+)?$|claude-3-(?:haiku|sonnet|opus)-2024|text-embedding|embed|whisper|tts)/i;

export interface ModelLikeForReasoning {
  id?: string;
  provider?: string;
  api?: string;
  baseUrl?: string;
  reasoning?: boolean;
  reasoningExplicit?: boolean;
  maxTokens?: number;
  compat?: Record<string, unknown>;
}

export function inferModelReasoningCapability(
  modelId: string,
  providerId?: string,
  api?: string,
  explicitReasoning?: boolean,
  reasoningExplicit?: boolean,
): boolean {
  if (explicitReasoning === true) return true;
  if (reasoningExplicit && explicitReasoning === false) return false;

  const probe = `${providerId ?? ""} ${modelId ?? ""}`.trim();
  if (NON_REASONING_MODEL_RE.test(modelId)) {
    return Boolean(explicitReasoning);
  }
  if (REASONING_MODEL_ID_RE.test(probe)) {
    return true;
  }
  if (api === "anthropic-messages" && providerId?.toLowerCase() === "anthropic") {
    return true;
  }
  return Boolean(explicitReasoning);
}

const OPENAI_COMPAT_ONLY_KEYS = [
  "supportsReasoningEffort",
  "requiresReasoningContentOnAssistantMessages",
  "thinkingFormat",
  "supportsStore",
  "supportsDeveloperRole",
  "maxTokensField",
] as const;

const ANTHROPIC_COMPAT_ONLY_KEYS = [
  "supportsEagerToolInputStreaming",
  "allowEmptySignature",
  "supportsCacheControlOnTools",
  "forceAdaptiveThinking",
  "supportsMessageThreads",
] as const;

export function stripCrossApiCompatHints(
  existingCompat: Record<string, unknown> | undefined,
  targetApi?: string,
): Record<string, unknown> | undefined {
  if (!existingCompat) return undefined;
  const cleaned: Record<string, unknown> = { ...existingCompat };
  const apiLower = (targetApi ?? "").toLowerCase();
  if (apiLower === "anthropic-messages") {
    for (const key of OPENAI_COMPAT_ONLY_KEYS) delete cleaned[key];
  } else if (apiLower === "openai-responses" || apiLower === "azure-openai-responses") {
    for (const key of OPENAI_COMPAT_ONLY_KEYS) delete cleaned[key];
    for (const key of ANTHROPIC_COMPAT_ONLY_KEYS) delete cleaned[key];
  } else if (apiLower === "openai-completions") {
    for (const key of ANTHROPIC_COMPAT_ONLY_KEYS) delete cleaned[key];
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

export function inferModelCompatHints(
  modelId: string,
  providerId?: string,
  baseUrl?: string,
  existingCompat?: Record<string, unknown>,
  reasoningEnabled?: boolean,
  api?: string,
): Record<string, unknown> | undefined {
  const base = existingCompat ? { ...existingCompat } : {};
  const url = (baseUrl ?? "").toLowerCase();
  const idLower = (modelId ?? "").toLowerCase();
  const provLower = (providerId ?? "").toLowerCase();
  const resolvedApi = (api ?? (provLower === "anthropic" || provLower === "custom_anthropic" ? "anthropic-messages" : "openai-completions")).toLowerCase();

  if (resolvedApi === "anthropic-messages") {
    const isOfficialAnthropicHost = !url || url.includes("api.anthropic.com");
    if (!isOfficialAnthropicHost || provLower === "custom" || provLower === "custom_anthropic" || provLower === "minimax") {
      if (base.supportsEagerToolInputStreaming === undefined) {
        base.supportsEagerToolInputStreaming = false;
      }
      if (base.allowEmptySignature === undefined) {
        base.allowEmptySignature = true;
      }
      if (base.supportsMessageThreads === undefined) {
        base.supportsMessageThreads = false;
      }
    }
    return Object.keys(base).length > 0 ? base : undefined;
  }

  if (resolvedApi === "openai-responses" || resolvedApi === "azure-openai-responses") {
    return Object.keys(base).length > 0 ? base : undefined;
  }

  const isReasoning = reasoningEnabled ?? inferModelReasoningCapability(modelId, providerId, resolvedApi);
  if (isReasoning && base.supportsReasoningEffort === undefined) {
    base.supportsReasoningEffort = true;
  }

  // Generic custom/third-party OpenAI-compatible gateways frequently reject OpenAI-only `store: false` or `developer` role.
  if (url && !url.includes("api.openai.com")) {
    if (base.supportsStore === undefined && (provLower === "custom" || (!url.includes("openrouter.ai") && !url.includes("api.x.ai")))) {
      base.supportsStore = false;
    }
    if (base.supportsDeveloperRole === undefined && provLower === "custom") {
      base.supportsDeveloperRole = false;
    }
  }

  // DeepSeek models served directly or behind OpenAI-compatible gateways need reasoning_content preserved on assistant turns
  if (idLower.includes("deepseek") && !url.includes("openrouter.ai")) {
    if (base.requiresReasoningContentOnAssistantMessages === undefined) {
      base.requiresReasoningContentOnAssistantMessages = true;
    }
    if ((provLower === "deepseek" || url.includes("deepseek.com")) && base.thinkingFormat === undefined) {
      base.thinkingFormat = "deepseek";
    }
  }

  if ((idLower.includes("qwen3") || idLower.includes("qwq")) && url && !url.includes("openrouter.ai") && !url.includes("together")) {
    if (base.thinkingFormat === undefined && (provLower.includes("qwen") || url.includes("dashscope") || url.includes("aliyuncs"))) {
      base.thinkingFormat = "qwen";
    }
  }

  return Object.keys(base).length > 0 ? base : undefined;
}

export function normalizeRuntimeModelReasoning(model: ModelLikeForReasoning | null | undefined): boolean {
  if (!model || !model.id) return false;
  const inferred = inferModelReasoningCapability(
    model.id,
    model.provider,
    model.api,
    model.reasoning,
    model.reasoningExplicit,
  );
  const changed = model.reasoning !== inferred;
  model.reasoning = inferred;

  const nextCompat = inferModelCompatHints(
    model.id,
    model.provider,
    model.baseUrl,
    model.compat,
    inferred,
    model.api,
  );
  if (nextCompat) {
    model.compat = nextCompat;
  }
  return changed;
}

const THINKING_BUDGET_RATIO: Record<AppThinkingLevel, number> = {
  off: 0,
  minimal: 0.08,
  low: 0.18,
  medium: 0.35,
  high: 0.55,
  xhigh: 0.72,
};

export function calibratedThinkingBudgetTokens(level: AppThinkingLevel, maxTokens = 16384): number {
  const ratio = THINKING_BUDGET_RATIO[level] ?? 0.35;
  if (ratio <= 0) return 0;
  const safeMax = Math.max(2048, maxTokens);
  return Math.max(512, Math.min(24_000, Math.floor(safeMax * ratio)));
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  getOverflowPatterns,
  isRetryableAssistantError,
  type AssistantMessage,
  type Model,
} from "@earendil-works/pi-ai";
import { ModelRegistry, type ModelRuntime } from "@earendil-works/pi-coding-agent";
import { readAgentDefaults } from "../piResources/config";
import { getAgentRuntimeConfig } from "../../../../../../packages/agents/main/src/core/agentRuntimeConfig";
import {
  enforceEnterpriseModelPolicy,
  formatQualifiedModelId,
  LOCAL_ONLY_PROVIDERS,
} from "../../../../../../packages/agents/main/src/core/billingPolicy";
import { readProviderMetaMap, type ProviderMetaEntry } from ".";
import { parseRetryAfterHeaderMs } from "../../../../../../packages/agents/brain/src/processors/escapeDrift";

export type PromptFailureCategory = "abort" | "context_overflow" | "transient_provider" | "fatal";

interface CircuitEntry {
  failures: number;
  openUntil: number;
}

const CONTEXT_OVERFLOW_EXTRA_RE =
  /(request\s+entity\s+too\s+large|exceeds\s+(?:the\s+)?(?:model|token)\s+limit|\b413\b)/i;

// Malformed tool-use/tool-result history patterns (OpenHands SDK classifier parity) trigger
// emergency compaction recovery once rather than fatally bricking the session.
const MALFORMED_HISTORY_RE =
  /(messages\s+with\s+role\s+['"]tool['"]\s+must\s+be\s+a\s+response|tool_use\s+ids\s+were\s+found\s+without|must\s+be\s+followed\s+by\s+tool\s+messages\s+responding\s+to\s+each)/i;

const TRANSIENT_PROVIDER_EXTRA_RE =
  /(bad\s+gateway|capacity\s+exceeded|service\s+(?:is\s+)?(?:currently\s+)?busy|model\s+(?:is\s+)?(?:currently\s+)?unavailable|temporarily\s+unavailable|try\s+again\s+in\s+a\s+moment|unable\s+to\s+get\s+json\s+response|upstream\s+connect\s+error|remote\s+protocol\s+error|failed\s+mid[- ]stream|stream\s+timed\s+out|timed\s+out\s+waiting\s+for\s+model\s+chunk|stream\s+(?:disconnected|interrupted|reset|ended\s+unexpectedly)|\boverloaded\b|connection\s+(?:reset|closed|dropped))/i;

const ABORT_ERROR_RE = /\b(aborted|abortError|operation\s+aborted|user\s+aborted)\b/i;

export const DEFAULT_FAILOVER_THRESHOLD = 2;
export const DEFAULT_FAILOVER_COOLDOWN_MS = 60_000;
export const MAX_RETRY_AFTER_WAIT_MS = 60_000;
export const DEFAULT_MAX_SAME_MODEL_RETRIES = 6;

export function isTransientProviderErrorMessage(message: string | undefined): boolean {
  if (!message) return false;
  if (TRANSIENT_PROVIDER_EXTRA_RE.test(message)) {
    return true;
  }
  const syntheticAssistantError = {
    role: "assistant",
    stopReason: "error",
    errorMessage: message,
  } as AssistantMessage;
  return isRetryableAssistantError(syntheticAssistantError);
}

function readHeaderValueCaseInsensitive(headers: unknown, name: string): string | undefined {
  if (!headers || typeof headers !== "object") return undefined;
  const want = name.toLowerCase();
  const maybeHeaders = headers as { get?: (key: string) => string | null | undefined };
  if (typeof maybeHeaders.get === "function") {
    const val = maybeHeaders.get(name) ?? maybeHeaders.get(want);
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  for (const [k, v] of Object.entries(headers as Record<string, unknown>)) {
    if (k.toLowerCase() !== want) continue;
    if (typeof v === "string" && v.trim()) return v.trim();
    if (Array.isArray(v) && typeof v[0] === "string" && v[0].trim()) return v[0].trim();
  }
  return undefined;
}

/**
 * Parses `Retry-After` / `retry-after-ms` HTTP headers or error-message hints
 * (adapted from OpenHands SDK `retry_after.py`), clamped safely between `0` and `maxWaitMs`.
 */
export function parseRetryAfterMs(
  error: unknown,
  nowMs = Date.now(),
  maxWaitMs = MAX_RETRY_AFTER_WAIT_MS,
): number {
  const errObj = error && typeof error === "object" ? (error as Record<string, unknown>) : undefined;
  const respObj = errObj?.response && typeof errObj.response === "object"
    ? (errObj.response as Record<string, unknown>)
    : undefined;
  const headerContainers = [errObj?.headers, respObj?.headers];

  for (const container of headerContainers) {
    const retryMsRaw = readHeaderValueCaseInsensitive(container, "retry-after-ms");
    if (retryMsRaw) {
      const ms = Number(retryMsRaw);
      if (Number.isFinite(ms) && ms > 0) {
        return Math.min(maxWaitMs, Math.ceil(ms));
      }
    }
    const retryAfterRaw = readHeaderValueCaseInsensitive(container, "retry-after");
    if (retryAfterRaw) {
      const parsedHeaderMs = parseRetryAfterHeaderMs(retryAfterRaw, maxWaitMs, nowMs);
      if (parsedHeaderMs !== null && parsedHeaderMs > 0) return parsedHeaderMs;
    }
  }

  const message = error instanceof Error ? error.message : String(error ?? "");
  const match =
    /\bretry[- ]after(?:-ms)?[:=\s]+(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|sec|seconds?)?\b/i.exec(message) ??
    /\btry\s+again\s+in\s+(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|sec|seconds?)\b/i.exec(message);
  if (match) {
    const amount = Number(match[1]);
    if (Number.isFinite(amount) && amount > 0) {
      const unit = (match[2] ?? "s").toLowerCase();
      const rawMs = unit.startsWith("ms") || unit.startsWith("millisecond") ? amount : amount * 1000;
      return Math.min(maxWaitMs, Math.ceil(rawMs));
    }
  }
  return 0;
}

export function classifyPromptFailure(error: unknown): PromptFailureCategory {
  if (error && typeof error === "object" && "name" in error && (error as { name?: unknown }).name === "AbortError") {
    return "abort";
  }
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error ?? "");
  if (ABORT_ERROR_RE.test(message)) return "abort";
  if (
    getOverflowPatterns().some((pattern) => pattern.test(message)) ||
    CONTEXT_OVERFLOW_EXTRA_RE.test(message) ||
    MALFORMED_HISTORY_RE.test(message)
  ) {
    return "context_overflow";
  }
  if (isTransientProviderErrorMessage(message)) {
    return "transient_provider";
  }
  return "fatal";
}

export class ProviderCircuitBreaker {
  private readonly entries = new Map<string, CircuitEntry>();

  constructor(
    private readonly failureThreshold = DEFAULT_FAILOVER_THRESHOLD,
    private readonly cooldownMs = DEFAULT_FAILOVER_COOLDOWN_MS,
  ) {}

  isOpen(qualifiedModelId: string, now = Date.now()): boolean {
    const entry = this.entries.get(qualifiedModelId);
    if (!entry) return false;
    if (entry.openUntil <= now) {
      if (entry.openUntil > 0) {
        this.entries.delete(qualifiedModelId);
      }
      return false;
    }
    return true;
  }

  recordFailure(
    qualifiedModelId: string,
    now = Date.now(),
  ): { tripped: boolean; failures: number; openUntil: number } {
    if (!qualifiedModelId.trim()) {
      return { tripped: false, failures: 0, openUntil: 0 };
    }
    const prev = this.entries.get(qualifiedModelId);
    const failures = (prev?.failures ?? 0) + 1;
    const tripped = failures >= this.failureThreshold;
    const openUntil = tripped ? now + this.cooldownMs : 0;
    this.entries.set(qualifiedModelId, { failures, openUntil });
    return { tripped, failures, openUntil };
  }

  recordSuccess(qualifiedModelId: string): void {
    if (qualifiedModelId.trim()) {
      this.entries.delete(qualifiedModelId);
    }
  }

  snapshot(now = Date.now()): Array<{ modelId: string; failures: number; open: boolean; openUntil: number }> {
    const out: Array<{ modelId: string; failures: number; open: boolean; openUntil: number }> = [];
    for (const [modelId, entry] of this.entries.entries()) {
      out.push({
        modelId,
        failures: entry.failures,
        open: entry.openUntil > now,
        openUntil: entry.openUntil,
      });
    }
    return out;
  }

  reset(): void {
    this.entries.clear();
  }
}

let sharedCircuitBreaker: ProviderCircuitBreaker | null = null;

export function getProviderCircuitBreaker(): ProviderCircuitBreaker {
  if (!sharedCircuitBreaker) {
    sharedCircuitBreaker = new ProviderCircuitBreaker();
  }
  return sharedCircuitBreaker;
}

export function resetProviderCircuitBreakerForTests(): void {
  sharedCircuitBreaker?.reset();
  sharedCircuitBreaker = null;
}

function isCandidateEnabled(model: Model<any>, metaMap: Record<string, ProviderMetaEntry>): boolean {
  const providerId = model.provider;
  const meta = providerId ? metaMap[providerId] : undefined;
  if (meta?.enabled === false) return false;
  if (meta?.disabledModels?.includes(model.id)) return false;
  return true;
}

function isCandidateEndpointReady(model: Model<any>, metaMap: Record<string, ProviderMetaEntry>): boolean {
  const providerId = String(model.provider ?? "").trim().toLowerCase();
  const api = String(model.api ?? "").trim().toLowerCase();
  const meta = model.provider ? metaMap[model.provider] : undefined;
  const hasBaseUrl =
    (typeof model.baseUrl === "string" && model.baseUrl.trim().length > 0) ||
    Boolean(meta?.customBaseUrl?.trim());
  if (
    providerId === "azure" ||
    providerId === "azure-openai-responses" ||
    api === "azure-openai-responses"
  ) {
    return (
      hasBaseUrl ||
      Boolean(process.env.AZURE_OPENAI_BASE_URL?.trim()) ||
      Boolean(process.env.AZURE_OPENAI_RESOURCE_NAME?.trim())
    );
  }
  if (providerId === "custom" || providerId === "openai-compatible") {
    return hasBaseUrl;
  }
  return true;
}

function resolveModelSpec(runtime: ModelRuntime, spec: string): Model<any> | undefined {
  const trimmed = spec.trim();
  if (!trimmed) return undefined;
  const slashIdx = trimmed.indexOf("/");
  if (slashIdx > 0) {
    const provider = trimmed.slice(0, slashIdx);
    const id = trimmed.slice(slashIdx + 1);
    const direct = typeof (runtime as { getModel?: unknown }).getModel === "function"
      ? new ModelRegistry(runtime).find(provider, id)
      : undefined;
    return direct ?? runtime.getModels().find((m) => m.provider === provider && m.id === id);
  }
  return runtime.getModels().find((m) => m.id === trimmed);
}

export interface SelectFailoverOptions {
  runtime: ModelRuntime | null | undefined;
  currentModel?: { provider?: string; id?: string; reasoning?: boolean; contextWindow?: number };
  excludeIds?: ReadonlySet<string>;
  circuitBreaker?: ProviderCircuitBreaker;
  fallbackSpecs?: readonly string[];
  metaMap?: Record<string, ProviderMetaEntry>;
  enforcePolicy?: (qualifiedModelId: string) => Promise<void>;
  /**
   * Matches OpenHands FallbackStrategy: only walk explicit fallbackSpecs unless
   * callers opt into scanning arbitrary runtime.getAvailable() providers.
   */
  allowUnconfiguredAutoFallback?: boolean;
}

export async function selectFailoverModel(opts: SelectFailoverOptions): Promise<{
  model: Model<any>;
  qualifiedId: string;
} | null> {
  if (!opts.runtime) return null;
  const breaker = opts.circuitBreaker ?? getProviderCircuitBreaker();
  const currentQualified = formatQualifiedModelId(opts.currentModel?.provider, opts.currentModel?.id);
  const metaMap = opts.metaMap ?? (await readProviderMetaMap().catch(() => ({} as Record<string, ProviderMetaEntry>)));
  const defaults = await readAgentDefaults().catch(() => null);
  const configuredFallbacks = opts.fallbackSpecs ?? defaults?.fallbackModels ?? [];
  const checkPolicy = opts.enforcePolicy ?? enforceEnterpriseModelPolicy;
  const localOnlyMode = getAgentRuntimeConfig().localOnlyMode;

  const seen = new Set<string>();
  const ordered: Model<any>[] = [];
  const addCandidate = (model: Model<any> | undefined) => {
    if (!model) return;
    if (localOnlyMode && !LOCAL_ONLY_PROVIDERS.has(String(model.provider ?? "").toLowerCase())) {
      return;
    }
    const qid = formatQualifiedModelId(model.provider, model.id);
    if (!qid || seen.has(qid)) return;
    if (qid === currentQualified || opts.excludeIds?.has(qid)) return;
    if (!isCandidateEnabled(model, metaMap) || !isCandidateEndpointReady(model, metaMap) || breaker.isOpen(qid)) {
      return;
    }
    seen.add(qid);
    ordered.push(model);
  };

  for (const spec of configuredFallbacks) {
    addCandidate(resolveModelSpec(opts.runtime, spec));
  }

  if (opts.allowUnconfiguredAutoFallback === true) {
    const available = await opts.runtime.getAvailable().catch(() => opts.runtime?.getModels() ?? []);
    const wantReasoning = Boolean(opts.currentModel?.reasoning);
    const sortedAvailable = [...available].sort((a, b) => {
      const aReason = wantReasoning && a.reasoning ? 1000 : 0;
      const bReason = wantReasoning && b.reasoning ? 1000 : 0;
      const aCtx = (a.contextWindow ?? 0) / 10_000;
      const bCtx = (b.contextWindow ?? 0) / 10_000;
      const aCost = (a.cost?.input ?? 1) + (a.cost?.output ?? 3);
      const bCost = (b.cost?.input ?? 1) + (b.cost?.output ?? 3);
      return bReason + bCtx - bCost * 0.1 - (aReason + aCtx - aCost * 0.1);
    });
    for (const candidate of sortedAvailable) {
      addCandidate(candidate);
    }
  }

  for (const candidate of ordered) {
    const qid = formatQualifiedModelId(candidate.provider, candidate.id);
    if (!qid) continue;
    try {
      await checkPolicy(qid);
      return { model: candidate, qualifiedId: qid };
    } catch {
      // Policy or capability denied this fallback candidate; keep trying next allowed candidate.
    }
  }

  return null;
}

export interface SelfHealingSession {
  model?: { provider?: string; id?: string; reasoning?: boolean; contextWindow?: number };
  setModel?: (model: Model<any>) => Promise<void>;
  compact?: (customInstructions?: string) => Promise<unknown>;
}

export interface RunWithSelfHealingOptions<T> {
  session: SelfHealingSession;
  runtime: ModelRuntime | null | undefined;
  signal?: AbortSignal;
  fallbackModel?: Model<any>;
  circuitBreaker?: ProviderCircuitBreaker;
  fallbackSpecs?: readonly string[];
  metaMap?: Record<string, ProviderMetaEntry>;
  enforcePolicy?: (qualifiedModelId: string) => Promise<void>;
  execute: () => Promise<T>;
  maxSameModelRetries?: number;
  retryBaseDelayMs?: number;
  onCompactionRecovery?: (info: { reason: string }) => void;
  onTransientRetry?: (info: {
    modelId: string;
    attempt: number;
    maxAttempts: number;
    delayMs: number;
    reason: string;
  }) => void;
  onModelFailover?: (info: { fromModelId: string; toModelId: string; model: Model<any>; reason: string }) => void;
}

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolvePromise, rejectPromise) => {
    if (signal?.aborted) {
      rejectPromise(Object.assign(new Error("Operation aborted"), { name: "AbortError" }));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      rejectPromise(Object.assign(new Error("Operation aborted"), { name: "AbortError" }));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolvePromise();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export async function runWithSelfHealing<T>(opts: RunWithSelfHealingOptions<T>): Promise<T> {
  const breaker = opts.circuitBreaker ?? getProviderCircuitBreaker();
  const attemptedModels = new Set<string>();
  const initialModel = (opts.session.model ?? opts.fallbackModel) as Model<any> | undefined;
  let compactedOnce = false;
  let failoverUsed = false;
  let sameModelRetries = 0;
  const maxSameModelRetries = Math.max(0, opts.maxSameModelRetries ?? DEFAULT_MAX_SAME_MODEL_RETRIES);
  const retryBaseDelayMs = Math.max(0, opts.retryBaseDelayMs ?? 1_500);

  for (;;) {
    if (opts.signal?.aborted) {
      if (failoverUsed && initialModel && typeof opts.session.setModel === "function") {
        await opts.session.setModel(initialModel).catch(() => undefined);
      }
      throw Object.assign(new Error("Operation aborted"), { name: "AbortError" });
    }
    const activeModel = opts.session.model ?? opts.fallbackModel;
    const activeId = formatQualifiedModelId(activeModel?.provider, activeModel?.id) ?? "unknown";
    attemptedModels.add(activeId);

    try {
      const result = await opts.execute();
      breaker.recordSuccess(activeId);
      return result;
    } catch (error) {
      if (opts.signal?.aborted) {
        if (failoverUsed && initialModel && typeof opts.session.setModel === "function") {
          await opts.session.setModel(initialModel).catch(() => undefined);
        }
        throw error;
      }
      const category = classifyPromptFailure(error);

      if (category === "context_overflow" && !compactedOnce && typeof opts.session.compact === "function") {
        compactedOnce = true;
        const msg = error instanceof Error ? error.message : String(error);
        opts.onCompactionRecovery?.({ reason: msg });
        await opts.session.compact(
          "Emergency compaction after context-window overflow. Preserve active goals, TaskGraph IDs, edited files, and recent errors cleanly.",
        );
        continue;
      }

      if (category === "transient_provider") {
        breaker.recordFailure(activeId);
        if (!failoverUsed && typeof opts.session.setModel === "function") {
          const picked = await selectFailoverModel({
            runtime: opts.runtime,
            currentModel: activeModel,
            excludeIds: attemptedModels,
            circuitBreaker: breaker,
            fallbackSpecs: opts.fallbackSpecs,
            metaMap: opts.metaMap,
            enforcePolicy: opts.enforcePolicy,
          });
          if (picked) {
            failoverUsed = true;
            const reason = error instanceof Error ? error.message : String(error);
            await opts.session.setModel(picked.model);
            opts.onModelFailover?.({
              fromModelId: activeId,
              toModelId: picked.qualifiedId,
              model: picked.model,
              reason,
            });
            continue;
          }
        }
        // Aligned with OpenCode's ModelRetry: when no backup failover candidate is configured or
        // available, retry transient failures on the active model with bounded exponential backoff.
        if (sameModelRetries < maxSameModelRetries) {
          sameModelRetries += 1;
          const jitter = Math.floor(Math.random() * Math.min(400, Math.max(1, retryBaseDelayMs * 0.2)));
          const cappedBackoffMs = Math.min(20_000, retryBaseDelayMs * 2 ** (sameModelRetries - 1)) + jitter;
          const retryAfterMs = parseRetryAfterMs(error);
          const delayMs = Math.max(cappedBackoffMs, retryAfterMs);
          const reason = error instanceof Error ? error.message : String(error);
          opts.onTransientRetry?.({
            modelId: activeId,
            attempt: sameModelRetries,
            maxAttempts: maxSameModelRetries,
            delayMs,
            reason,
          });
          await abortableSleep(delayMs, opts.signal);
          continue;
        }
      }

      if (failoverUsed && initialModel && typeof opts.session.setModel === "function") {
        await opts.session.setModel(initialModel).catch(() => undefined);
      }
      throw error;
    }
  }
}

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
import { readAgentDefaults } from "../../piResources/config";
import { getAgentRuntimeConfig } from "../mainAgent/core/agentRuntimeConfig";
import {
  enforceEnterpriseModelPolicy,
  formatQualifiedModelId,
  LOCAL_ONLY_PROVIDERS,
} from "../mainAgent/core/billingPolicy";
import { readProviderMetaMap, type ProviderMetaEntry } from "./index";

export type PromptFailureCategory = "abort" | "context_overflow" | "transient_provider" | "fatal";

interface CircuitEntry {
  failures: number;
  openUntil: number;
}

const CONTEXT_OVERFLOW_EXTRA_RE =
  /(request\s+entity\s+too\s+large|exceeds\s+(?:the\s+)?(?:model|token)\s+limit|\b413\b)/i;

const TRANSIENT_PROVIDER_EXTRA_RE = /(bad\s+gateway|capacity\s+exceeded)/i;

const ABORT_ERROR_RE = /\b(aborted|abortError|operation\s+aborted|user\s+aborted)\b/i;

export const DEFAULT_FAILOVER_THRESHOLD = 2;
export const DEFAULT_FAILOVER_COOLDOWN_MS = 60_000;

export function classifyPromptFailure(error: unknown): PromptFailureCategory {
  if (error && typeof error === "object" && "name" in error && (error as { name?: unknown }).name === "AbortError") {
    return "abort";
  }
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error ?? "");
  if (ABORT_ERROR_RE.test(message)) return "abort";
  if (
    getOverflowPatterns().some((pattern) => pattern.test(message)) ||
    CONTEXT_OVERFLOW_EXTRA_RE.test(message)
  ) {
    return "context_overflow";
  }
  const syntheticAssistantError = {
    role: "assistant",
    stopReason: "error",
    errorMessage: message,
  } as AssistantMessage;
  if (isRetryableAssistantError(syntheticAssistantError) || TRANSIENT_PROVIDER_EXTRA_RE.test(message)) {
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
    if (!isCandidateEnabled(model, metaMap) || breaker.isOpen(qid)) return;
    seen.add(qid);
    ordered.push(model);
  };

  for (const spec of configuredFallbacks) {
    addCandidate(resolveModelSpec(opts.runtime, spec));
  }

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
  onCompactionRecovery?: (info: { reason: string }) => void;
  onModelFailover?: (info: { fromModelId: string; toModelId: string; model: Model<any>; reason: string }) => void;
}

export async function runWithSelfHealing<T>(opts: RunWithSelfHealingOptions<T>): Promise<T> {
  const breaker = opts.circuitBreaker ?? getProviderCircuitBreaker();
  const attemptedModels = new Set<string>();
  let compactedOnce = false;
  let failoverUsed = false;

  for (;;) {
    if (opts.signal?.aborted) {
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
      }

      throw error;
    }
  }
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Model } from "@earendil-works/pi-ai";
import { ModelRegistry, type ModelRuntime } from "@earendil-works/pi-coding-agent";
import { getAgentRuntimeConfig } from "../../../../../../packages/agents/main/src/core/agentRuntimeConfig";
import { LOCAL_ONLY_PROVIDERS } from "../../../../../../packages/agents/main/src/core/billingPolicy";
import { readAgentDefaults, type AutoModeStrategy } from "../piResources/config";
import { readProviderMetaMap, type ProviderMetaEntry } from "../providers";

export function isLocalModelProvider(provider?: string): boolean {
  return LOCAL_ONLY_PROVIDERS.has(String(provider ?? "").trim().toLowerCase());
}

export function assertModelAllowedByLocalLock(model: { provider?: string; id?: string } | undefined): void {
  const cfg = getAgentRuntimeConfig();
  if (!cfg.localOnlyMode || !model) return;
  if (!isLocalModelProvider(model.provider)) {
    throw new Error(
      `Local-Only Privacy Lock active: provider "${model.provider ?? "unknown"}" (${model.id ?? "unknown"}) is a cloud route and cannot be invoked.`,
    );
  }
}

export type ModelRoutingRole = "coordinator" | "explore" | "worker" | "browser" | "fast";

export interface ArchitectEditorPair {
  enabled: boolean;
  architectModel?: Model<any>;
  editorModel?: Model<any>;
}

function isModelEnabled(
  model: Model<any>,
  metaMap: Record<string, ProviderMetaEntry>,
): boolean {
  const providerId = model.provider;
  const meta = providerId ? metaMap[providerId] : undefined;
  if (meta?.enabled === false) return false;
  if (meta?.disabledModels?.includes(model.id)) return false;
  return true;
}

function scoreAutoCandidate(model: Model<any>, strategy: AutoModeStrategy): number {
  const id = `${model.provider}/${model.id}`.toLowerCase();
  const totalCost = (model.cost?.input ?? 1) + (model.cost?.output ?? 3);
  const isFastHint = /(flash|haiku|mini|nano|instant|turbo|lite)/u.test(id);
  const isQualityHint = /(opus|sonnet|gpt-5|o3|o4|reasoner|pro|4\.6|4\.7|gemini-2\.5-pro|r1)/u.test(id);
  const isReasoning = Boolean(model.reasoning);

  switch (strategy) {
    case "cost":
      return (model.provider === "ollama" || model.provider === "lmstudio" ? 2000 : 0) + (1000 / Math.max(0.05, totalCost));
    case "speed":
      return (isFastHint ? 1000 : 0) + (100 / Math.max(0.05, totalCost));
    case "quality":
      return (isQualityHint ? 1000 : 0) + (isReasoning ? 300 : 0) + ((model.contextWindow ?? 0) / 10000);
    case "balanced":
    default:
      return (isQualityHint ? 450 : 0) + (isFastHint ? 200 : 0) + (isReasoning ? 150 : 0) + (100 / Math.max(0.1, totalCost));
  }
}

export async function resolveConfiguredModel(
  runtime: ModelRuntime | null | undefined,
  spec: string | undefined,
  strategy: AutoModeStrategy = "balanced",
  fallback?: Model<any>,
): Promise<Model<any> | undefined> {
  const localOnly = getAgentRuntimeConfig().localOnlyMode;
  const safeFallback = fallback && (!localOnly || isLocalModelProvider(fallback.provider)) ? fallback : undefined;
  if (!runtime) {
    if (localOnly && !safeFallback) {
      throw new Error("Local-Only Privacy Lock active: no local/on-device model available; cloud fallback blocked.");
    }
    return safeFallback;
  }
  const trimmed = (spec ?? "").trim();
  const metaMap = await readProviderMetaMap().catch(() => ({} as Record<string, ProviderMetaEntry>));
  const allowed = (model: Model<any>) => isModelEnabled(model, metaMap) && (!localOnly || isLocalModelProvider(model.provider));

  if (trimmed && trimmed !== "__auto__") {
    const slashIdx = trimmed.indexOf("/");
    const registry = new ModelRegistry(runtime);
    if (slashIdx > 0) {
      const provider = trimmed.slice(0, slashIdx);
      const id = trimmed.slice(slashIdx + 1);
      if (localOnly && !isLocalModelProvider(provider)) {
        throw new Error(`Local-Only Privacy Lock active: requested cloud provider "${provider}" is blocked.`);
      }
      const exact = registry.find(provider, id);
      if (exact && allowed(exact)) return exact;
    } else {
      const match = runtime.getModels().find((m) => m.id === trimmed && allowed(m));
      if (match) return match;
    }
  }

  const available = await runtime.getAvailable().catch(() => runtime.getModels());
  const candidates = available.filter((model) => allowed(model));
  if (candidates.length === 0) {
    if (localOnly && !safeFallback) {
      throw new Error("Local-Only Privacy Lock active: no local/on-device model available; cloud fallback blocked.");
    }
    return safeFallback;
  }

  const sorted = [...candidates].sort((a, b) => scoreAutoCandidate(b, strategy) - scoreAutoCandidate(a, strategy));
  return sorted[0] ?? safeFallback;
}

export async function resolveAlternateModel(
  runtime: ModelRuntime | null | undefined,
  avoid?: { provider?: string; id?: string },
  strategy: AutoModeStrategy = "quality",
  fallback?: Model<any>,
): Promise<Model<any> | undefined> {
  const localOnly = getAgentRuntimeConfig().localOnlyMode;
  const safeFallback = fallback && (!localOnly || isLocalModelProvider(fallback.provider)) ? fallback : undefined;
  if (!runtime) return safeFallback;
  const metaMap = await readProviderMetaMap().catch(() => ({} as Record<string, ProviderMetaEntry>));
  const available = await runtime.getAvailable().catch(() => runtime.getModels());
  const pool = available.filter((model) => {
    if (!isModelEnabled(model, metaMap)) return false;
    if (localOnly && !isLocalModelProvider(model.provider)) return false;
    if (avoid && model.provider === avoid.provider && model.id === avoid.id) return false;
    return true;
  });
  if (pool.length === 0) return resolveConfiguredModel(runtime, "__auto__", strategy, fallback);
  const sorted = [...pool].sort((a, b) => scoreAutoCandidate(b, strategy) - scoreAutoCandidate(a, strategy));
  return sorted[0] ?? safeFallback;
}

export async function resolveRoleModel(
  runtime: ModelRuntime | null | undefined,
  role: ModelRoutingRole,
  fallback?: Model<any>,
  strategyOverride?: AutoModeStrategy,
): Promise<Model<any> | undefined> {
  const localOnly = getAgentRuntimeConfig().localOnlyMode;
  const safeFallback = fallback && (!localOnly || isLocalModelProvider(fallback.provider)) ? fallback : undefined;
  if (!runtime) {
    if (localOnly && !safeFallback) {
      throw new Error("Local-Only Privacy Lock active: no local/on-device model available; cloud fallback blocked.");
    }
    return safeFallback;
  }
  const defaults = await readAgentDefaults().catch(() => null);
  const strategy = strategyOverride ?? defaults?.autoModeStrategy ?? "balanced";
  let spec = defaults?.defaultModel;
  if (role === "explore" && defaults?.exploreSubagentModel) spec = defaults.exploreSubagentModel;
  else if (role === "worker" && defaults?.workerSubagentModel) spec = defaults.workerSubagentModel;
  else if (role === "browser" && defaults?.browserSubagentModel) spec = defaults.browserSubagentModel;
  else if (role === "fast" && defaults?.fastModel) spec = defaults.fastModel;

  if ((!spec || !spec.trim()) && role !== "coordinator" && safeFallback) {
    return safeFallback;
  }
  if ((!spec || !spec.trim()) && !defaults?.autoModeEnabled && safeFallback) {
    return safeFallback;
  }
  return resolveConfiguredModel(runtime, defaults?.autoModeEnabled ? (spec || "__auto__") : spec, strategy, safeFallback);
}

export async function resolveArchitectEditorPair(
  runtime: ModelRuntime | null | undefined,
  fallback?: Model<any>,
): Promise<ArchitectEditorPair> {
  const cfg = getAgentRuntimeConfig();
  if (!cfg.architectEditorEnabled) {
    const model = await resolveRoleModel(runtime, "coordinator", fallback);
    return { enabled: false, architectModel: model, editorModel: model };
  }
  const defaults = await readAgentDefaults().catch(() => null);
  const strategy = defaults?.autoModeStrategy ?? "balanced";
  const architectModel = await resolveRoleModel(runtime, "coordinator", fallback);
  const editorSpec =
    cfg.editorModelId.trim() ||
    defaults?.workerSubagentModel?.trim() ||
    defaults?.fastModel?.trim();
  const editorModel = editorSpec
    ? await resolveConfiguredModel(runtime, editorSpec, "speed", architectModel)
    : await resolveRoleModel(runtime, "worker", architectModel);
  void strategy;
  return { enabled: true, architectModel, editorModel };
}

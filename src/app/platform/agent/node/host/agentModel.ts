/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { agentHome } from "@app/storage";
import { stat } from "node:fs/promises";
import { join } from "node:path";

import { ModelRegistry, ModelRuntime } from "@earendil-works/pi-coding-agent";
import type { Model } from "@earendil-works/pi-ai";

import { generateTraceId } from "@app/loggingShared";
import { hostReceived as hostReceivedLog, hostDispatched as hostDispatchedLog, hostFailed as hostFailedLog } from "./agentHostLog";
import type { ProviderRegistrySource } from "./agentHostProviderRegistry";
import type { AppThinkingLevel } from "../../../../code/electronMain/ipc/validation";
import { type AgentHostState } from "./core/stateShape";
import { createDefaultAgentHostState } from "./core/defaultState";
import { defaultAgentWorkspaceDir } from "./core/hostPaths";
import { normalizeRuntimeModelReasoning, inferModelReasoningCapability, type ModelLikeForReasoning } from "../../../../code/electronMain/host/context/modelReasoning";
import type { ProviderConfig, ModelConfig } from "../../../../code/electronMain/host/composition/agentHostTypes";
import {
  BUILTIN_PROVIDER_METAS,
  classifyProviderOrigin,
  getModelGovernancePolicy,
  getProviderCatalogEpoch,
  inferProviderKind,
  isProviderVisibleUnderPolicy,
  isServerProviderId,
  readAuthFileMap,
  readProviderMetaMap,
} from "../../../../code/electronMain/host/providers";

let state: AgentHostState = createDefaultAgentHostState();
let emitRendererEvent: (channel: string, payload: unknown) => void = () => undefined;
let ninsorAgentHome: () => string = () => agentHome();
let readModelsConfig: () => Promise<{ providers: Record<string, unknown> }> = async () => ({ providers: {} });

export function installAgentModel(deps: {
  state: AgentHostState;
  emitRendererEvent: (channel: string, payload: unknown) => void;
  ninsorAgentHome: () => string;
  readModelsConfig: () => Promise<{ providers: Record<string, unknown> }>;
}): void {
  if (deps.state) state = deps.state;
  if (deps.emitRendererEvent) emitRendererEvent = deps.emitRendererEvent;
  if (deps.ninsorAgentHome) ninsorAgentHome = deps.ninsorAgentHome;
  if (deps.readModelsConfig) readModelsConfig = deps.readModelsConfig;
}

async function setModel(modelId: string, options?: { traceId?: string; sessionId?: string }): Promise<void> {
  const traceId = options?.traceId ?? generateTraceId();
  const targetSession = (options?.sessionId && state.resolveSession?.(options.sessionId)) || state.session;
  const sessionId = options?.sessionId ?? targetSession?.sessionId;
  hostReceivedLog("agent:set-model", traceId, sessionId);
  if (!targetSession) {
    const err = new Error("app-agent: session not initialized");
    hostFailedLog("agent:set-model", traceId, err);
    throw err;
  }

  const runtime = state.modelRuntime ?? await ModelRuntime.create({
    authPath: join(ninsorAgentHome(), "auth.json"),
    modelsPath: join(ninsorAgentHome(), "models.json"),
    refreshOnCreate: false,
  });
  const [provider, ...modelParts] = modelId.split("/");
  const next = new ModelRegistry(runtime).find(provider, modelParts.join("/"));
  if (!next) {
    const err = new Error(`app-agent: model ${modelId} not found`);
    hostFailedLog("agent:set-model", traceId, err);
    throw err;
  }
  try {
    normalizeRuntimeModelReasoning(next as unknown as ModelLikeForReasoning);
    const prevThinking = targetSession.thinkingLevel as AppThinkingLevel;
    await targetSession.setModel(next);
    if (targetSession === state.session) state.model = next;
    const afterThinking = targetSession.thinkingLevel as AppThinkingLevel;
    if (afterThinking !== prevThinking) {
      emitRendererEvent("pi://thinking-level-update", {
        sessionId: targetSession.sessionId,
        level: afterThinking,
      });
    }
    emitRendererEvent("pi://models-update", {
      sessionId: targetSession.sessionId,
      providers: [...state.providerRegistry.keys()],
      activeModelId: next?.id ?? null,
    });
    hostDispatchedLog("agent:set-model", traceId, sessionId);
  } catch (error) {
    hostFailedLog("agent:set-model", traceId, error);
    throw error;
  }
}

async function setThinkingLevel(level: AppThinkingLevel, options?: { traceId?: string; sessionId?: string }): Promise<AppThinkingLevel> {
  const traceId = options?.traceId ?? generateTraceId();
  const targetSession = (options?.sessionId && state.resolveSession?.(options.sessionId)) || state.session;
  const sessionId = options?.sessionId ?? targetSession?.sessionId;
  hostReceivedLog("agent:set-thinking-level", traceId, sessionId);
  if (!targetSession) {
    const err = new Error("app-agent: session not initialized");
    hostFailedLog("agent:set-thinking-level", traceId, err);
    throw err;
  }
  try {
    normalizeRuntimeModelReasoning(targetSession.model as unknown as ModelLikeForReasoning);
    (targetSession.setThinkingLevel as (lvl: AppThinkingLevel, opts?: { persist?: boolean }) => void)(level, { persist: true });
    const applied = targetSession.thinkingLevel as AppThinkingLevel;
    const settingsMgr = (targetSession as unknown as {
      settingsManager?: { setModelThinkingLevel?: (provider: string, id: string, lvl: AppThinkingLevel) => void };
    }).settingsManager;
    if (targetSession.model && settingsMgr?.setModelThinkingLevel) {
      try {
        settingsMgr.setModelThinkingLevel(targetSession.model.provider, targetSession.model.id, applied);
      } catch {}
    }
    emitRendererEvent("pi://thinking-level-update", {
      sessionId: targetSession.sessionId,
      level: applied,
    });
    hostDispatchedLog("agent:set-thinking-level", traceId, sessionId);
    return applied;
  } catch (error) {
    hostFailedLog("agent:set-thinking-level", traceId, error);
    throw error;
  }
}

function getModel(): Model<any> | undefined {
  return state.model;
}

function getModelRuntime(): ModelRuntime | null {
  return state.modelRuntime;
}

function getCwd(): string {
  return state.cwd ?? defaultAgentWorkspaceDir();
}

async function authStatus() {
  const runtime = state.modelRuntime ?? await ModelRuntime.create({
    authPath: join(ninsorAgentHome(), "auth.json"),
    modelsPath: join(ninsorAgentHome(), "models.json"),
    refreshOnCreate: false,
  });

  const providers = runtime.getProviders().map((provider) => provider.id);
  const available = await runtime.getAvailable().catch(() => []);

  const configuredModels = runtime.getModels().filter((model) => {
    const provider = (model as unknown as { provider?: string }).provider;
    return provider ? runtime.hasConfiguredAuth(provider) : false;
  });
  return {
    ready: available.length > 0 || configuredModels.length > 0 || providers.some((provider) => runtime.hasConfiguredAuth(provider)),
    hasAuthFile: (await stat(join(ninsorAgentHome(), "auth.json"), { throwIfNoEntry: false }))?.isFile() ?? false,
    providers,
  };
}

function mapNinsorApiToBackend(api: unknown): string {
  switch (api) {
    case "anthropic-messages":
      return "messages";
    case "openai-responses":
      return "responses";
    case "google-generative-ai":
      return "google_genai";
    case "bedrock-converse-stream":
      return "bedrock_converse";
    case "azure-openai-responses":
      return "azure_responses";
    case "google-vertex":
      return "vertex_ai";
    default:
      return "chat_completions";
  }
}

type ProviderCatalogResult = {
  providers: readonly ProviderConfig[];
  models: readonly ModelConfig[];
  policy: Awaited<ReturnType<typeof getModelGovernancePolicy>>;
};

let cachedProviderCatalog: {
  runtime: unknown;
  epoch: number;
  result: ProviderCatalogResult;
} | null = null;
let inFlightProviderCatalog: {
  runtime: unknown;
  epoch: number;
  promise: Promise<ProviderCatalogResult>;
} | null = null;

async function providerCatalog(): Promise<ProviderCatalogResult> {
  const runtime = state.modelRuntime;
  const epoch = getProviderCatalogEpoch();
  if (
    runtime &&
    cachedProviderCatalog &&
    cachedProviderCatalog.runtime === runtime &&
    cachedProviderCatalog.epoch === epoch
  ) {
    return cachedProviderCatalog.result;
  }
  if (
    runtime &&
    inFlightProviderCatalog &&
    inFlightProviderCatalog.runtime === runtime &&
    inFlightProviderCatalog.epoch === epoch
  ) {
    return inFlightProviderCatalog.promise;
  }

  const loadPromise = computeProviderCatalog(runtime, epoch);
  if (runtime) {
    inFlightProviderCatalog = { runtime, epoch, promise: loadPromise };
  }
  try {
    return await loadPromise;
  } finally {
    if (inFlightProviderCatalog?.promise === loadPromise) {
      inFlightProviderCatalog = null;
    }
  }
}

async function computeProviderCatalog(
  runtime: typeof state.modelRuntime,
  epoch: number,
): Promise<ProviderCatalogResult> {
  const policy = await getModelGovernancePolicy();
  if (!runtime) return { providers: [], models: [], policy };

  const storedConfig = await readModelsConfig();
  const metaMap = await readProviderMetaMap();
  const authMap = await readAuthFileMap();

  const configuredIds = Object.keys(storedConfig.providers);
  const metaIds = Object.keys(metaMap);
  const runtimeIds = [...runtime.getRegisteredProviderIds()];
  const presetIds = BUILTIN_PROVIDER_METAS.map((entry) => entry.id);

  const orderedIds: string[] = [];
  const seenIds = new Set<string>();
  for (const id of [...configuredIds, ...metaIds, ...runtimeIds, ...presetIds]) {
    if (!id || seenIds.has(id)) continue;
    const cfg = (storedConfig.providers[id] as Record<string, unknown> | undefined) ?? {};
    const meta = metaMap[id];
    const kind = inferProviderKind(id, meta?.providerKind ?? (typeof cfg.providerKind === "string" ? cfg.providerKind : undefined));
    if (!isProviderVisibleUnderPolicy(id, kind)) continue;
    seenIds.add(id);
    orderedIds.push(id);
  }

  const runtimeModels = runtime.getModels();
  const resolvedApiByProvider = new Map<string, string>();
  for (const model of runtimeModels) {
    const providerId = (model as { provider?: string }).provider;
    const api = (model as { api?: string }).api;
    if (!providerId || !api) continue;
    if (!resolvedApiByProvider.has(providerId)) resolvedApiByProvider.set(providerId, api);
  }

  const visibleProviderSet = new Set(orderedIds);
  const providers = orderedIds.map((id) => {
    const storedEntry = (storedConfig.providers[id] as Record<string, unknown> | undefined) ?? {};
    const meta = metaMap[id];
    const presetMeta = BUILTIN_PROVIDER_METAS.find((entry) => entry.id === id);
    const config: Record<string, unknown> = (runtime.getRegisteredProviderConfig(id) as Record<string, unknown> | undefined) ?? storedEntry;
    const authConfigured = runtime.hasConfiguredAuth(id);
    const cred = authMap[id];
    const hasStoredSecret = Boolean(
      (typeof cred?.key === "string" && cred.key.trim().length > 0) ||
      (typeof cred?.accessKeyId === "string" && cred.accessKeyId.trim().length > 0 && typeof cred?.secretAccessKey === "string" && cred.secretAccessKey.trim().length > 0),
    );
    const explicitKind = meta?.providerKind
      ?? (typeof storedEntry.providerKind === "string" ? storedEntry.providerKind : undefined)
      ?? presetMeta?.providerKind;
    const providerKind = inferProviderKind(id, explicitKind);
    const origin = classifyProviderOrigin(id, providerKind);
    const editable = !isServerProviderId(id);
    const attribution = state.providerRegistry.get(id);
    const isExtensionRegistered = runtimeIds.includes(id) && !configuredIds.includes(id);
    const source: ProviderRegistrySource = attribution?.source
      ?? (isExtensionRegistered ? "pi-extension" : (configuredIds.includes(id) ? "user-config" : "builtin"));

    const resolvedApi = resolvedApiByProvider.get(id) ?? config?.api;
    const apiBackend = resolvedApi ? mapNinsorApiToBackend(resolvedApi) : (meta?.apiBackend ?? presetMeta?.apiBackend ?? "chat_completions");
    const requiresCredForToggle = id === "openai" || id === "anthropic" || id === "google";
    const enabled = requiresCredForToggle
      ? meta?.enabled === true || (meta?.enabled === undefined && (authConfigured || hasStoredSecret))
      : meta?.enabled === true || (meta?.enabled === undefined && isServerProviderId(id));

    return {
      id,
      providerKind,
      origin,
      editable,
      builtin: Boolean(presetMeta || runtimeIds.includes(id)),
      enabled,
      hasStoredSecret,
      label: isServerProviderId(id) ? "App Server" : (meta?.label ?? (config?.name as string | undefined) ?? presetMeta?.label ?? id),
      apiKey: isServerProviderId(id) ? undefined : (typeof cred?.key === "string" && cred.key.trim().length > 0 ? cred.key.trim() : undefined),
      baseUrl: isServerProviderId(id)
        ? undefined
        : (meta?.customBaseUrl?.trim() || (typeof storedEntry.baseUrl === "string" && storedEntry.baseUrl.trim().length > 0 ? storedEntry.baseUrl.trim() : undefined)),
      overrideBaseUrl: Boolean(
        meta?.overrideBaseUrl ||
          (meta?.customBaseUrl && meta.customBaseUrl.trim().length > 0) ||
          (typeof storedEntry.baseUrl === "string" && storedEntry.baseUrl.trim().length > 0),
      ),
      apiBackend,
      authScheme:
        meta?.authScheme ??
        (config?.authHeader ? "bearer" : (presetMeta?.authScheme ?? (apiBackend === "messages" ? "x_api_key" : "bearer"))),
      deploymentName: meta?.deploymentName,
      apiVersion: meta?.apiVersion,
      region: meta?.region,
      accessKeyId: isServerProviderId(id) ? undefined : cred?.accessKeyId,
      secretAccessKey: isServerProviderId(id) ? undefined : cred?.secretAccessKey,
      useCredentialChain: meta?.useCredentialChain,
      projectId: meta?.projectId,
      location: meta?.location,
      disabledModels: meta?.disabledModels ?? [],
      source,
      ...(attribution?.extensionPath ? { extensionPath: attribution.extensionPath } : {}),
    };
  });

  const enabledByProvider = new Map(providers.map((p) => [p.id, p.enabled]));
  const models = runtimeModels.flatMap((model) => {
    const value = model as Model<any>;
    if (!value.id || !value.provider) return [];
    const providerId = value.provider;
    const modelId = value.id;
    if (!visibleProviderSet.has(providerId)) return [];

    const meta = metaMap[providerId];
    const storedProvider = storedConfig.providers[providerId] as
      | { models?: Array<{ id?: string; name?: string; reasoning?: boolean; reasoningExplicit?: boolean }> }
      | undefined;
    const configuredModel = Array.isArray(storedProvider?.models)
      ? storedProvider.models.find((entry) => entry && entry.id === modelId)
      : undefined;
    const serverManaged = isServerProviderId(providerId);
    if (!serverManaged && !configuredModel) return [];

    const disabledSet = new Set(meta?.disabledModels ?? []);
    const providerEnabled = enabledByProvider.get(providerId) ?? serverManaged;
    const modelEnabled = providerEnabled && !disabledSet.has(modelId);

    const reasoningExplicit = Boolean(
      configuredModel?.reasoningExplicit ?? (typeof configuredModel?.reasoning === "boolean"),
    );
    const reasoning = inferModelReasoningCapability(
      modelId,
      providerId,
      value.api,
      typeof configuredModel?.reasoning === "boolean" ? configuredModel.reasoning : value.reasoning,
      reasoningExplicit,
    );
    return [{
      modelId,
      providerId,
      name: configuredModel?.name !== undefined ? configuredModel.name : (value.name ?? ""),
      contextWindow: value.contextWindow,
      maxOutputTokens: value.maxTokens,
      reasoning,
      input: value.input,
      cost: {
        input: value.cost.input,
        output: value.cost.output,
        cacheRead: value.cost.cacheRead,
        cacheWrite: value.cost.cacheWrite,
      },
      enabled: modelEnabled,
    }];
  });

  const result: ProviderCatalogResult = {
    providers: providers as unknown as readonly ProviderConfig[],
    models: models as unknown as readonly ModelConfig[],
    policy,
  };
  if (getProviderCatalogEpoch() === epoch) {
    cachedProviderCatalog = { runtime, epoch, result };
  }
  return result;
}

export {
  setModel,
  setThinkingLevel,
  getModel,
  getModelRuntime,
  getCwd,
  authStatus,
  providerCatalog,
};

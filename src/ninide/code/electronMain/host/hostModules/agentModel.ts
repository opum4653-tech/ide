/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { agentHome } from "@ninide/storage";
import { stat } from "node:fs/promises";
import { join } from "node:path";

import { ModelRegistry, ModelRuntime } from "@earendil-works/pi-coding-agent";
import type { Model } from "@earendil-works/pi-ai";

import { generateTraceId } from "@ninide/logging-shared";
import { hostReceived as hostReceivedLog, hostDispatched as hostDispatchedLog, hostFailed as hostFailedLog } from "../agentHostLog";
import type { ProviderRegistrySource } from "../agentHostProviderRegistry";
import type { NinIDEThinkingLevel } from "../../ipc/validation";
import { type AgentHostState, } from "./stateShape";
import { createDefaultAgentHostState } from "./defaultState";
import type { ProviderConfig, ModelConfig } from "./bootstrap/agentHostTypes";

let state: AgentHostState = createDefaultAgentHostState();
let emitRendererEvent: (channel: string, payload: unknown) => void = () => undefined;
let piHome: () => string = () => agentHome();  
let readModelsConfig: () => Promise<{ providers: Record<string, unknown> }> = async () => ({ providers: {} });

export function installAgentModel(deps: {
	state: AgentHostState;
	emitRendererEvent: (channel: string, payload: unknown) => void;
	piHome: () => string;
	readModelsConfig: () => Promise<{ providers: Record<string, unknown> }>;
}): void {

	if (deps.state) state = deps.state;
	if (deps.emitRendererEvent) emitRendererEvent = deps.emitRendererEvent;
	if (deps.piHome) piHome = deps.piHome;
	if (deps.readModelsConfig) readModelsConfig = deps.readModelsConfig;
}

async function setModel(modelId: string, options?: { traceId?: string; sessionId?: string }): Promise<void> {
  const traceId = options?.traceId ?? generateTraceId();
  const targetSession = (options?.sessionId && state.resolveSession?.(options.sessionId)) || state.session;
  const sessionId = options?.sessionId ?? targetSession?.sessionId;
  hostReceivedLog("agent:set-model", traceId, sessionId);
  if (!targetSession) {
    const err = new Error("ninide-agent: session not initialized");
    hostFailedLog("agent:set-model", traceId, err);
    throw err;
  }

  const runtime = state.modelRuntime ?? await ModelRuntime.create({ authPath: join(piHome(), "auth.json"), modelsPath: join(piHome(), "models.json"), refreshOnCreate: false });
  const [provider, ...modelParts] = modelId.split("/");
  const next = new ModelRegistry(runtime).find(provider, modelParts.join("/"));
  if (!next) {
    const err = new Error(`ninide-agent: model ${modelId} not found`);
    hostFailedLog("agent:set-model", traceId, err);
    throw err;
  }
  try {
    await targetSession.setModel(next);
    if (targetSession === state.session) state.model = next;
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

async function setThinkingLevel(level: NinIDEThinkingLevel, options?: { traceId?: string; sessionId?: string }): Promise<NinIDEThinkingLevel> {
  const traceId = options?.traceId ?? generateTraceId();
  const targetSession = (options?.sessionId && state.resolveSession?.(options.sessionId)) || state.session;
  const sessionId = options?.sessionId ?? targetSession?.sessionId;
  hostReceivedLog("agent:set-thinking-level", traceId, sessionId);
  if (!targetSession) {
    const err = new Error("ninide-agent: session not initialized");
    hostFailedLog("agent:set-thinking-level", traceId, err);
    throw err;
  }
  try {

    targetSession.setThinkingLevel(level);
    const applied = targetSession.thinkingLevel as NinIDEThinkingLevel;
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
  return state.cwd ?? process.cwd();
}

async function authStatus() {
  const runtime = state.modelRuntime ?? await ModelRuntime.create({
    authPath: join(piHome(), "auth.json"),
    modelsPath: join(piHome(), "models.json"),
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
    hasAuthFile: (await stat(join(piHome(), "auth.json"), { throwIfNoEntry: false }))?.isFile() ?? false,
    providers,
  };
}

async function providerCatalog(): Promise<{ providers: readonly ProviderConfig[]; models: readonly ModelConfig[] }> {
  const runtime = state.modelRuntime;
  if (!runtime) return { providers: [], models: [] };

  const storedConfig = await readModelsConfig();
  const allModels = runtime.getModels().filter((model) => {
    const value = model as Model<any>;
    const providerId = value.provider ?? "custom";
    const modelId = value.id ?? "unknown";
    const configured = Object.prototype.hasOwnProperty.call(storedConfig.providers, providerId);
    const authenticated = runtime.hasConfiguredAuth(providerId);
    if (!configured && !authenticated) return false;
    if (providerId === "xai" || /(^|[/:-])grok([/:-]|$)/i.test(modelId) || /grok/i.test(value.name ?? "")) return false;
    return true;
  });

  const configuredIds = Object.keys(storedConfig.providers);

  const extensionRegisteredIds = [...runtime.getRegisteredProviderIds()]
    .filter((id) => !configuredIds.includes(id) && id !== "xai");
  const providerIds = [...configuredIds, ...extensionRegisteredIds];

  const resolvedApiByProvider = new Map<string, string>();
  for (const model of runtime.getModels()) {
    const providerId = (model as { provider?: string }).provider;
    const api = (model as { api?: string }).api;
    if (!providerId || !api) continue;
    if (!resolvedApiByProvider.has(providerId)) resolvedApiByProvider.set(providerId, api);
  }
  const providers = providerIds.map((id) => {
    const config: Record<string, unknown> = (runtime.getRegisteredProviderConfig(id) as Record<string, unknown> | undefined) ?? (storedConfig.providers[id] as Record<string, unknown>) ?? {};
    const authConfigured = runtime.hasConfiguredAuth(id);
    const providerKind = id.startsWith("custom_anthropic") ? "custom_anthropic" :
      ["anthropic", "openai", "pi", "deepseek", "qwen", "minimax", "minimax_openai", "minimax_cn", "orcarouter", "sandbase", "custom"].includes(id) ? id : "custom";
    const attribution = state.providerRegistry.get(id);
    const isExtensionRegistered = extensionRegisteredIds.includes(id);
    const source: ProviderRegistrySource = attribution?.source
      ?? (isExtensionRegistered ? "pi-extension" : (configuredIds.includes(id) ? "user-config" : "builtin"));

    const resolvedApi = resolvedApiByProvider.get(id) ?? config?.api;
    const apiBackend = resolvedApi === "anthropic-messages" ? "messages"
      : resolvedApi === "openai-responses" ? "responses"
      : resolvedApi === "openai-completions" ? "chat_completions"
      : "chat_completions";
    return {
      id,
      providerKind,
      label: config?.name ?? id,
      apiKey: authConfigured ? "••••••••" : undefined,
      baseUrl: config?.baseUrl,
      apiBackend,

      authScheme: config?.authHeader ? "bearer" : "x_api_key",
      source,
      ...(attribution?.extensionPath ? { extensionPath: attribution.extensionPath } : {}),
    };
  });
  const models = allModels.flatMap((model) => {
    const value = model as Model<any>;

    if (!value.id || !value.provider) return [];
    const providerId = value.provider;
    const modelId = value.id;

    if (providerId === "xai" || /(^|[/:-])grok([/:-]|$)/i.test(modelId) || /grok/i.test(value.name ?? "")) return [];

    return [{
      modelId,
      providerId,
      name: value.name ?? modelId,
      contextWindow: value.contextWindow,
      reasoning: value.reasoning ?? false,
      input: value.input,
      cost: {
        input: value.cost.input,
        output: value.cost.output,
        cacheRead: value.cost.cacheRead,
        cacheWrite: value.cost.cacheWrite,
      },
    }];
  });
  return { providers: providers as unknown as readonly ProviderConfig[], models: models as unknown as readonly ModelConfig[] };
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

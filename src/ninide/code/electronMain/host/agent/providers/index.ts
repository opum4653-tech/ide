/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join } from "node:path";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import type { AgentHostState } from "../mainAgent/core/stateShape";
import {
  ALLOWED_USER_BYOK_KINDS,
  MAX_USER_BYOK_PROVIDERS,
  SERVER_PROVIDER_ID,
  assertDeleteProviderAllowed,
  assertModelMutationAllowed,
  countUserByokProviders,
  evaluateSaveProviderPolicy,
  type ModelGovernancePolicy,
} from "./modelPolicy";
import { getServerCatalogStatus } from "./serverCatalog";

export * from "./modelPolicy";
export * from "./serverCatalog";

export interface ProviderDraft {
  id: string;
  providerKind: string;
  label?: string;
  apiKey?: string;
  baseUrl?: string;
  apiBackend?: string;
  authScheme?: string;
  contextWindow?: number;
}
export interface ModelDraft {
  modelId: string;
  providerId: string;
  name?: string;
  contextWindow?: number;
  maxTokens?: number;
  reasoning?: boolean;
  input?: Array<"text" | "image">;
  cost?: { input: number; output: number; cacheRead: number; cacheWrite: number };
  compat?: Record<string, unknown>;
}

let hostState: AgentHostState | null = null;
let hostPiHome: () => string = () => "";

export function installModelConfig(deps: { state: AgentHostState; piHome: () => string }): void {
  if (deps.state) hostState = deps.state;
  if (deps.piHome) hostPiHome = deps.piHome;
}

function modelsFile(): string {
  return join(hostPiHome(), "models.json");
}
function authFile(): string {
  return join(hostPiHome(), "auth.json");
}

async function atomicWrite(file: string, contents: string): Promise<void> {

  await mkdir(hostPiHome(), { recursive: true, mode: 0o700 });
  try {
    await chmod(hostPiHome(), 0o700);
  } catch {
     
  }
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, contents, { encoding: "utf8", mode: 0o600 });
  await rename(temporary, file);
}

export async function readModelsConfig(): Promise<{ providers: Record<string, any>; [key: string]: any }> {
  try {
    return JSON.parse(await readFile(modelsFile(), "utf8"));
  } catch {
    return { providers: {} };
  }
}

async function writeModelsConfig(config: { providers: Record<string, any>; [key: string]: any }): Promise<void> {
  await atomicWrite(modelsFile(), `${JSON.stringify(config, null, 2)}\n`);

  if (hostState?.modelRuntime) {
    await hostState.modelRuntime.refresh({ allowNetwork: false });
  }
}

export async function getStoredApiKey(providerId: string): Promise<string | undefined> {
  try {
    const auth = JSON.parse(await readFile(authFile(), "utf8")) as Record<string, { type?: string; key?: string }>;
    const key = auth?.[providerId]?.key;
    return typeof key === "string" && key.trim().length > 0 ? key.trim() : undefined;
  } catch {
    return undefined;
  }
}

async function updateStoredApiKey(providerId: string, apiKey: string | undefined): Promise<void> {
  let auth: Record<string, unknown> = {};
  try {
    auth = JSON.parse(await readFile(authFile(), "utf8"));
  } catch {
     
  }
  if (apiKey) auth[providerId] = { type: "api_key", key: apiKey };
  else delete auth[providerId];
  await atomicWrite(authFile(), `${JSON.stringify(auth, null, 2)}\n`);
}

export async function getModelGovernancePolicy(): Promise<ModelGovernancePolicy> {
  const config = await readModelsConfig();
  const serverStatus = getServerCatalogStatus();
  return {
    serverProviderId: SERVER_PROVIDER_ID,
    allowedUserByokKinds: [...ALLOWED_USER_BYOK_KINDS],
    maxUserByokProviders: MAX_USER_BYOK_PROVIDERS,
    userByokCount: countUserByokProviders(config.providers ?? {}),
    serverConfigured: serverStatus.endpointConfigured,
    serverStatus: serverStatus.status,
    ...(serverStatus.syncedAt ? { serverSyncedAt: serverStatus.syncedAt } : {}),
    ...(serverStatus.error ? { serverError: serverStatus.error } : {}),
  };
}

export async function saveProvider(provider: ProviderDraft): Promise<void> {
  const config = await readModelsConfig();
  const existingProviders = config.providers ?? {};
  const policyResult = evaluateSaveProviderPolicy(provider, existingProviders);
  if (!policyResult.ok) {
    throw new Error(`${policyResult.code}: ${policyResult.message}`);
  }
  const current = existingProviders[provider.id] ?? {};
  config.providers[provider.id] = {
    ...current,
    providerKind: policyResult.kind,
    origin: policyResult.origin,
    name: provider.label || current.name,
    baseUrl: provider.baseUrl || current.baseUrl,
    api:
      provider.apiBackend === "messages"
        ? "anthropic-messages"
        : provider.apiBackend === "responses"
          ? "openai-responses"
          : "openai-completions",

    authHeader: provider.authScheme === "bearer",
    models: current.models ?? [],
  };
  await writeModelsConfig(config);
  if (provider.apiKey && !provider.apiKey.startsWith("•")) {
    await updateStoredApiKey(provider.id, provider.apiKey);
    await hostState?.modelRuntime?.setRuntimeApiKey(provider.id, provider.apiKey);
  }
  if (hostState?.modelRuntime) {
    try {
      await hostState.modelRuntime.refresh({ allowNetwork: false, providers: [provider.id] });
    } catch (error) {
      console.error(`[ninide] runtime refresh after save-provider failed`, error);
    }
  }
}

export async function saveModel(model: ModelDraft): Promise<void> {
  assertModelMutationAllowed(model.providerId);
  const config = await readModelsConfig();
  const provider = config.providers[model.providerId];
  if (!provider) throw new Error(`Pi provider not found: ${model.providerId}`);
  const models = Array.isArray(provider.models) ? provider.models.filter((item: any) => item.id !== model.modelId) : [];

  const previous = Array.isArray(provider.models)
    ? provider.models.find((item: any) => item.id === model.modelId)
    : undefined;
  const reasoning = model.reasoning ?? previous?.reasoning ?? false;
  const input = model.input ?? previous?.input;
  const cost = model.cost ?? previous?.cost;
  const compat = model.compat ?? previous?.compat;
  models.push({
    id: model.modelId,
    name: model.name ?? model.modelId,
    contextWindow: model.contextWindow ?? previous?.contextWindow ?? 128000,
    maxTokens: model.maxTokens ?? previous?.maxTokens ?? 16384,
    reasoning,
    ...(input ? { input } : {}),
    ...(cost ? { cost } : {}),
    ...(compat ? { compat } : {}),
  });
  provider.models = models;
  await writeModelsConfig(config);
  if (hostState?.modelRuntime) {
    try {
      await hostState.modelRuntime.refresh({ allowNetwork: false, providers: [model.providerId] });
    } catch (error) {
      console.error(`[ninide] runtime refresh after save-model failed`, error);
    }
  }
}

export async function deleteModel(providerId: string, modelId: string): Promise<void> {
  assertModelMutationAllowed(providerId);
  const config = await readModelsConfig();
  const provider = config.providers[providerId];
  if (provider) provider.models = (provider.models ?? []).filter((item: any) => item.id !== modelId);
  await writeModelsConfig(config);
  if (hostState?.modelRuntime) {
    try {
      await hostState.modelRuntime.refresh({ allowNetwork: false, providers: [providerId] });
    } catch (error) {
      console.error(`[ninide] runtime refresh after delete-model failed`, error);
    }
    await restoreActiveModelAfterMutation(providerId, modelId);
  }
}

async function restoreActiveModelAfterMutation(providerId: string, modelId?: string): Promise<void> {
  if (!hostState?.session || !hostState.model || hostState.model.provider !== providerId || (modelId && hostState.model.id !== modelId)) return;
  const fallback = hostState.modelRuntime
    ?.getAvailableSnapshot()
    .find((candidate) => candidate.provider !== providerId || candidate.id !== modelId);
  if (!fallback) {
    hostState.model = undefined;
    return;
  }
  try {
    await hostState.session.setModel(fallback);
    hostState.model = fallback;
  } catch (error) {
    console.error(`[ninide] failed to restore active model after provider mutation`, error);
    hostState.model = undefined;
  }
}

export async function deleteProvider(id: string): Promise<void> {
  assertDeleteProviderAllowed(id);
  const config = await readModelsConfig();
  delete config.providers[id];
  await writeModelsConfig(config);
  await hostState?.modelRuntime?.removeRuntimeApiKey(id).catch(() => undefined);
  await updateStoredApiKey(id, undefined);
  if (hostState?.modelRuntime) {
    try {
      await hostState.modelRuntime.refresh({ allowNetwork: false, providers: [id] });
    } catch (error) {
      console.error(`[ninide] runtime refresh after delete-provider failed`, error);
    }
    await restoreActiveModelAfterMutation(id);
  }
}

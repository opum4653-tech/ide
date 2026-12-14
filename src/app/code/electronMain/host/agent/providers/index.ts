/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join } from "node:path";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { readStoredCredential } from "@earendil-works/pi-coding-agent";
import type { AgentHostState } from "../mainAgent/core/stateShape";
import {
  ALLOWED_USER_BYOK_KINDS,
  MAX_USER_BYOK_PROVIDERS,
  SERVER_PROVIDER_ID,
  assertDeleteProviderAllowed,
  assertModelMutationAllowed,
  countUserByokProviders,
  evaluateSaveProviderPolicy,
  invalidateProviderCatalogCache,
  type ModelGovernancePolicy,
} from "./modelPolicy";
import { BUILTIN_PROVIDER_META_MAP, findBuiltinProviderMeta } from "./presets";
import { getServerCatalogStatus } from "./serverCatalog";
import { inferModelCompatHints, inferModelReasoningCapability } from "../context/modelReasoning";

export * from "./modelPolicy";
export * from "./presets";
export * from "./serverCatalog";

export interface ProviderMetaEntry {
  providerKind?: string;
  label?: string;
  enabled?: boolean;
  overrideBaseUrl?: boolean;
  customBaseUrl?: string;
  deploymentName?: string;
  apiVersion?: string;
  region?: string;
  useCredentialChain?: boolean;
  projectId?: string;
  location?: string;
  disabledModels?: string[];
}

const providerMetaStringFields = [
  "providerKind",
  "label",
  "customBaseUrl",
  "deploymentName",
  "apiVersion",
  "region",
  "projectId",
  "location",
] as const satisfies readonly (keyof ProviderMetaEntry)[];

const providerMetaBooleanFields = [
  "enabled",
  "overrideBaseUrl",
  "useCredentialChain",
] as const satisfies readonly (keyof ProviderMetaEntry)[];

const providerMetaFields = new Set<string>([
  ...providerMetaStringFields,
  ...providerMetaBooleanFields,
  "disabledModels",
]);

export interface ProviderDraft {
  id: string;
  providerKind: string;
  label?: string;
  apiKey?: string;
  baseUrl?: string;
  overrideBaseUrl?: boolean;
  enabled?: boolean;
  apiBackend?: string;
  authScheme?: string;
  contextWindow?: number;
  deploymentName?: string;
  apiVersion?: string;
  region?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  useCredentialChain?: boolean;
  projectId?: string;
  location?: string;
  disabledModels?: string[];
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

interface StoredCredentialRecord {
  type?: string;
  key?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
}

let hostState: AgentHostState | null = null;
let hostPiHome: () => string = () => "";
const injectedEnvKeys = new Set<string>();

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

function metaFile(): string {
  return join(hostPiHome(), "provider-meta.json");
}

async function atomicWrite(file: string, contents: string): Promise<void> {
  await mkdir(hostPiHome(), { recursive: true, mode: 0o700 });
  try {
    await chmod(hostPiHome(), 0o700);
  } catch {
    // ignore permission adjustments on Windows
  }
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, contents, { encoding: "utf8", mode: 0o600 });
  await rename(temporary, file);
}

export async function readModelsConfig(): Promise<{ providers: Record<string, any>; [key: string]: any }> {
  try {
    const parsed = JSON.parse(await readFile(modelsFile(), "utf8"));
    return { providers: {}, ...parsed };
  } catch {
    return { providers: {} };
  }
}

export async function readProviderMetaMap(): Promise<Record<string, ProviderMetaEntry>> {
  try {
    const parsed = JSON.parse(await readFile(metaFile(), "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, ProviderMetaEntry>)
      : {};
  } catch {
    return {};
  }
}

export function parseProviderMetaMap(value: unknown): Record<string, ProviderMetaEntry> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("providerMeta must be an object");
  }

  const result = Object.create(null) as Record<string, ProviderMetaEntry>;
  for (const [providerId, rawEntry] of Object.entries(value)) {
    if (!providerId || providerId === "__proto__" || providerId === "constructor" || providerId === "prototype") {
      throw new Error("providerMeta contains an invalid provider id");
    }
    if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) {
      throw new Error(`providerMeta.${providerId} must be an object`);
    }

    const source = rawEntry as Record<string, unknown>;
    const unknownField = Object.keys(source).find((field) => field !== "testModel" && !providerMetaFields.has(field));
    if (unknownField) {
      throw new Error(`providerMeta.${providerId}.${unknownField} is not supported`);
    }

    const entry: ProviderMetaEntry = {};
    for (const field of providerMetaStringFields) {
      const fieldValue = source[field];
      if (fieldValue === undefined) continue;
      if (typeof fieldValue !== "string") {
        throw new Error(`providerMeta.${providerId}.${field} must be a string`);
      }
      Object.assign(entry, { [field]: fieldValue });
    }
    for (const field of providerMetaBooleanFields) {
      const fieldValue = source[field];
      if (fieldValue === undefined) continue;
      if (typeof fieldValue !== "boolean") {
        throw new Error(`providerMeta.${providerId}.${field} must be a boolean`);
      }
      Object.assign(entry, { [field]: fieldValue });
    }
    if (source.disabledModels !== undefined) {
      if (!Array.isArray(source.disabledModels) || !source.disabledModels.every((model) => typeof model === "string")) {
        throw new Error(`providerMeta.${providerId}.disabledModels must be an array of strings`);
      }
      entry.disabledModels = source.disabledModels;
    }
    result[providerId] = entry;
  }

  return result;
}

async function writeProviderMetaMap(meta: Record<string, ProviderMetaEntry>): Promise<void> {
  await atomicWrite(metaFile(), `${JSON.stringify(meta, null, 2)}\n`);
}

export async function restoreProviderMetaMap(value: unknown): Promise<void> {
  const meta = parseProviderMetaMap(value);
  await writeProviderMetaMap(meta);
  if (hostState?.modelRuntime) {
    await hostState.modelRuntime.refresh({ allowNetwork: false });
  }
}

async function writeModelsConfig(config: { providers: Record<string, any>; [key: string]: any }): Promise<void> {
  await atomicWrite(modelsFile(), `${JSON.stringify(config, null, 2)}\n`);
  if (hostState?.modelRuntime) {
    await hostState.modelRuntime.refresh({ allowNetwork: false });
  }
}

export async function readAuthFileMap(): Promise<Record<string, StoredCredentialRecord>> {
  try {
    const parsed = JSON.parse(await readFile(authFile(), "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, StoredCredentialRecord>)
      : {};
  } catch {
    return {};
  }
}

export async function getStoredApiKey(providerId: string): Promise<string | undefined> {
  const cred = readStoredCredential(providerId, authFile()) as StoredCredentialRecord | undefined;
  const key = cred?.key;
  return typeof key === "string" && key.trim().length > 0 ? key.trim() : undefined;
}

export async function hasStoredSecret(providerId: string): Promise<boolean> {
  const rec = readStoredCredential(providerId, authFile()) as StoredCredentialRecord | undefined;
  if (!rec) return false;
  return Boolean(
    (typeof rec.key === "string" && rec.key.trim().length > 0) ||
    (typeof rec.accessKeyId === "string" && rec.accessKeyId.trim().length > 0 && typeof rec.secretAccessKey === "string" && rec.secretAccessKey.trim().length > 0),
  );
}

async function updateStoredCredential(
  providerId: string,
  patch: {
    apiKey?: string | null;
    accessKeyId?: string | null;
    secretAccessKey?: string | null;
  } | null,
): Promise<void> {
  if (patch === null) {
    await hostState?.modelRuntime?.logout(providerId).catch(() => undefined);
    const auth = await readAuthFileMap();
    if (providerId in auth) {
      delete auth[providerId];
      await atomicWrite(authFile(), `${JSON.stringify(auth, null, 2)}\n`);
    }
    return;
  }
  const auth = await readAuthFileMap();
  const prev: StoredCredentialRecord = auth[providerId] ?? { type: "api_key" };
  const next: StoredCredentialRecord = { ...prev, type: "api_key" };
  if (patch.apiKey !== undefined) {
    if (patch.apiKey === null || !patch.apiKey.trim()) delete next.key;
    else next.key = patch.apiKey.trim();
  }
  if (patch.accessKeyId !== undefined) {
    if (patch.accessKeyId === null || !patch.accessKeyId.trim()) delete next.accessKeyId;
    else next.accessKeyId = patch.accessKeyId.trim();
  }
  if (patch.secretAccessKey !== undefined) {
    if (patch.secretAccessKey === null || !patch.secretAccessKey.trim()) delete next.secretAccessKey;
    else next.secretAccessKey = patch.secretAccessKey.trim();
  }
  if (next.key || (next.accessKeyId && next.secretAccessKey)) {
    auth[providerId] = next;
    await atomicWrite(authFile(), `${JSON.stringify(auth, null, 2)}\n`);
  } else {
    await hostState?.modelRuntime?.logout(providerId).catch(() => undefined);
    delete auth[providerId];
    await atomicWrite(authFile(), `${JSON.stringify(auth, null, 2)}\n`);
  }
}

function setManagedEnv(key: string, value: string | undefined): void {
  if (value && value.trim()) {
    process.env[key] = value.trim();
    injectedEnvKeys.add(key);
  } else if (injectedEnvKeys.has(key)) {
    delete process.env[key];
    injectedEnvKeys.delete(key);
  }
}

export async function syncProviderRuntimeAuthAndEnv(): Promise<void> {
  const runtime = hostState?.modelRuntime;
  const auth = await readAuthFileMap();
  const metaMap = await readProviderMetaMap();

  for (const key of [...injectedEnvKeys]) {
    delete process.env[key];
    injectedEnvKeys.delete(key);
  }

  const allIds = new Set<string>([
    ...Object.keys(auth),
    ...Object.keys(metaMap),
    ...(runtime?.getRegisteredProviderIds() ?? []),
  ]);

  for (const id of allIds) {
    const rec = auth[id];
    const meta = metaMap[id];
    const enabled = meta?.enabled !== false;
    if (enabled && typeof rec?.key === "string" && rec.key.trim().length > 0) {
      await runtime?.setRuntimeApiKey(id, rec.key.trim()).catch(() => undefined);
    } else {
      await runtime?.removeRuntimeApiKey(id).catch(() => undefined);
    }
  }

  const azureMeta = metaMap["azure-openai-responses"] ?? metaMap["azure"];
  const azureCred = auth["azure-openai-responses"] ?? auth["azure"];
  if (azureMeta?.enabled !== false && (azureCred?.key || azureMeta?.customBaseUrl || azureMeta?.deploymentName)) {
    setManagedEnv("AZURE_OPENAI_API_KEY", azureCred?.key);
    setManagedEnv("AZURE_OPENAI_BASE_URL", azureMeta?.customBaseUrl);
    setManagedEnv("AZURE_OPENAI_API_VERSION", azureMeta?.apiVersion);
    if (azureMeta?.deploymentName) {
      const modelsConfig = await readModelsConfig().catch(() => ({ providers: {} as Record<string, { models?: Array<{ id?: string }> }> }));
      const configuredAzureModel =
        (modelsConfig.providers["azure-openai-responses"]?.models?.[0]?.id
          ?? modelsConfig.providers["azure"]?.models?.[0]?.id)?.trim();
      const targetModel = configuredAzureModel || "gpt-4o";
      const allAzureModels = [
        ...(runtime?.getModels("azure") ?? []),
        ...(runtime?.getModels("azure-openai-responses") ?? []),
      ];
      const pairs = [
        `${targetModel}=${azureMeta.deploymentName.trim()}`,
        ...allAzureModels.map((model) => `${model.id}=${azureMeta.deploymentName!.trim()}`),
      ];
      setManagedEnv("AZURE_OPENAI_DEPLOYMENT_NAME_MAP", [...new Set(pairs)].join(","));
    }
  }

  const bedrockMeta = metaMap["amazon-bedrock"];
  const bedrockCred = auth["amazon-bedrock"];
  if (bedrockMeta?.enabled !== false && (bedrockCred || bedrockMeta?.region || bedrockMeta?.useCredentialChain)) {
    setManagedEnv("AWS_REGION", bedrockMeta?.region);
    if (!bedrockMeta?.useCredentialChain && bedrockCred?.accessKeyId && bedrockCred?.secretAccessKey) {
      setManagedEnv("AWS_ACCESS_KEY_ID", bedrockCred.accessKeyId);
      setManagedEnv("AWS_SECRET_ACCESS_KEY", bedrockCred.secretAccessKey);
    }
    if (bedrockCred?.key) {
      setManagedEnv("AWS_BEARER_TOKEN_BEDROCK", bedrockCred.key);
    }
  }

  const vertexMeta = metaMap["google-vertex"];
  if (vertexMeta?.enabled !== false && vertexMeta) {
    setManagedEnv("GOOGLE_CLOUD_PROJECT", vertexMeta.projectId);
    setManagedEnv("GOOGLE_CLOUD_LOCATION", vertexMeta.location);
  }
}

function resolvePiApiName(apiBackend?: string, builtinApi?: string): string {
  switch (apiBackend) {
    case "messages":
      return "anthropic-messages";
    case "responses":
      return "openai-responses";
    case "google_genai":
      return "google-generative-ai";
    case "bedrock_converse":
      return "bedrock-converse-stream";
    case "azure_responses":
      return "azure-openai-responses";
    case "vertex_ai":
      return "google-vertex";
    case "chat_completions":
      return "openai-completions";
    default:
      return builtinApi || "openai-completions";
  }
}

export async function getModelGovernancePolicy(): Promise<ModelGovernancePolicy> {
  const config = await readModelsConfig();
  const metaMap = await readProviderMetaMap();
  const mergedProviders: Record<string, unknown> = { ...metaMap, ...(config.providers ?? {}) };
  const serverStatus = getServerCatalogStatus();
  return {
    serverProviderId: SERVER_PROVIDER_ID,
    allowedUserByokKinds: [...ALLOWED_USER_BYOK_KINDS],
    maxUserByokProviders: MAX_USER_BYOK_PROVIDERS,
    userByokCount: countUserByokProviders(mergedProviders),
    serverConfigured: serverStatus.endpointConfigured,
    serverStatus: serverStatus.status,
    ...(serverStatus.syncedAt ? { serverSyncedAt: serverStatus.syncedAt } : {}),
    ...(serverStatus.error ? { serverError: serverStatus.error } : {}),
  };
}

export async function saveProvider(provider: ProviderDraft): Promise<void> {
  const config = await readModelsConfig();
  const existingProviders = config.providers ?? {};
  const metaMap = await readProviderMetaMap();
  const policyResult = evaluateSaveProviderPolicy(provider, { ...metaMap, ...existingProviders });
  if (!policyResult.ok) {
    throw new Error(`${policyResult.code}: ${policyResult.message}`);
  }

  const builtinMeta = BUILTIN_PROVIDER_META_MAP.get(provider.id) ?? findBuiltinProviderMeta(provider.providerKind);
  const isBuiltinRuntimeProvider = Boolean(
    builtinMeta && (hostState?.modelRuntime?.getRegisteredProviderIds().includes(provider.id) || BUILTIN_PROVIDER_META_MAP.has(provider.id)),
  );

  const prevMeta = metaMap[provider.id] ?? {};
  const nextMeta: ProviderMetaEntry = {
    ...prevMeta,
    providerKind: policyResult.kind,
    label: provider.label ?? prevMeta.label ?? builtinMeta?.label ?? provider.id,
    enabled: provider.enabled ?? prevMeta.enabled ?? Boolean(provider.useCredentialChain),
    ...(provider.deploymentName !== undefined ? { deploymentName: provider.deploymentName } : {}),
    ...(provider.apiVersion !== undefined ? { apiVersion: provider.apiVersion } : {}),
    ...(provider.region !== undefined ? { region: provider.region } : {}),
    ...(provider.useCredentialChain !== undefined ? { useCredentialChain: provider.useCredentialChain } : {}),
    ...(provider.projectId !== undefined ? { projectId: provider.projectId } : {}),
    ...(provider.location !== undefined ? { location: provider.location } : {}),
    ...(provider.disabledModels !== undefined ? { disabledModels: provider.disabledModels } : {}),
  };
  if (provider.overrideBaseUrl === false) {
    delete nextMeta.customBaseUrl;
    delete nextMeta.overrideBaseUrl;
  } else if (provider.baseUrl !== undefined) {
    const trimmedRawUrl = provider.baseUrl.trim();
    if (trimmedRawUrl) {
      nextMeta.customBaseUrl = trimmedRawUrl;
      nextMeta.overrideBaseUrl = true;
    } else {
      delete nextMeta.customBaseUrl;
      delete nextMeta.overrideBaseUrl;
    }
  }
  metaMap[provider.id] = nextMeta;
  await writeProviderMetaMap(metaMap);

  const credPatch: {
    apiKey?: string | null;
    accessKeyId?: string | null;
    secretAccessKey?: string | null;
  } = {};
  let hasCredChange = false;
  if (provider.apiKey !== undefined) {
    credPatch.apiKey = provider.apiKey.trim() || null;
    hasCredChange = true;
  }
  if (provider.accessKeyId !== undefined) {
    credPatch.accessKeyId = provider.accessKeyId.trim() || null;
    hasCredChange = true;
  }
  if (provider.secretAccessKey !== undefined) {
    credPatch.secretAccessKey = provider.secretAccessKey.trim() || null;
    hasCredChange = true;
  }
  if (hasCredChange) {
    await updateStoredCredential(provider.id, credPatch);
  }

  const current = existingProviders[provider.id] ?? {};
  const existingModels = Array.isArray(current.models) ? current.models : [];
  const nextBaseUrl = provider.overrideBaseUrl === false
    ? undefined
    : provider.baseUrl !== undefined
      ? (provider.baseUrl.trim() || undefined)
      : (typeof current.baseUrl === "string" && current.baseUrl.trim() ? current.baseUrl.trim() : undefined);
  const effectiveBaseUrl = isBuiltinRuntimeProvider
    ? nextBaseUrl
    : (nextBaseUrl || builtinMeta?.baseUrl);

  if (isBuiltinRuntimeProvider && !effectiveBaseUrl && existingModels.length === 0) {
    if (existingProviders[provider.id]) {
      delete config.providers[provider.id];
      await writeModelsConfig(config);
    }
  } else if (effectiveBaseUrl || existingModels.length > 0 || !isBuiltinRuntimeProvider) {
    const rawFallbackUrl = effectiveBaseUrl || (isBuiltinRuntimeProvider ? undefined : builtinMeta?.baseUrl);
    const isChatCompletionsEndpoint = Boolean(rawFallbackUrl && /\/chat\/completions\/?$/u.test(rawFallbackUrl));
    const isResponsesEndpoint = Boolean(rawFallbackUrl && /\/responses\/?$/u.test(rawFallbackUrl));
    const isMessagesEndpoint = Boolean(rawFallbackUrl && /\/messages\/?$/u.test(rawFallbackUrl));
    const fallbackUrl = rawFallbackUrl
      ? rawFallbackUrl.replace(/\/(?:chat\/completions|responses|messages)\/?$/u, "")
      : rawFallbackUrl;
    const inferredApi = isChatCompletionsEndpoint
      ? "openai-completions"
      : isResponsesEndpoint
        ? "openai-responses"
        : isMessagesEndpoint
          ? "anthropic-messages"
          : resolvePiApiName(provider.apiBackend ?? builtinMeta?.apiBackend, current.api);
    const nextProviderEntry: Record<string, unknown> = {
      ...current,
      providerKind: policyResult.kind,
      origin: policyResult.origin,
      name: nextMeta.label,
      api: inferredApi,
      authHeader: (isChatCompletionsEndpoint || isResponsesEndpoint)
        ? true
        : (provider.authScheme ?? builtinMeta?.authScheme) === "bearer",
      models: existingModels,
    };
    if (fallbackUrl) {
      nextProviderEntry.baseUrl = fallbackUrl;
    } else {
      delete nextProviderEntry.baseUrl;
    }
    config.providers[provider.id] = nextProviderEntry;
    await writeModelsConfig(config);
  }

  await syncProviderRuntimeAuthAndEnv();
  invalidateProviderCatalogCache();

  if (hostState?.modelRuntime) {
    try {
      await hostState.modelRuntime.refresh({ allowNetwork: false, providers: [provider.id] });
    } catch (error) {
      console.error("[app] runtime refresh after save-provider failed", error);
    }
  }
}

export async function toggleModelVisibility(providerId: string, modelId: string, enabled: boolean): Promise<void> {
  const metaMap = await readProviderMetaMap();
  const prevMeta = metaMap[providerId] ?? {};
  const disabled = new Set(prevMeta.disabledModels ?? []);
  if (enabled) disabled.delete(modelId);
  else disabled.add(modelId);
  metaMap[providerId] = {
    ...prevMeta,
    disabledModels: [...disabled],
  };
  await writeProviderMetaMap(metaMap);
  invalidateProviderCatalogCache();
}

export async function saveModel(model: ModelDraft): Promise<void> {
  assertModelMutationAllowed(model.providerId);
  const config = await readModelsConfig();
  let provider = config.providers[model.providerId];
  if (!provider) {
    const builtinMeta = BUILTIN_PROVIDER_META_MAP.get(model.providerId);
    const meta = (await readProviderMetaMap())[model.providerId];
    if (!builtinMeta && !hostState?.modelRuntime?.getRegisteredProviderIds().includes(model.providerId)) {
      throw new Error(`Pi provider not found: ${model.providerId}`);
    }
    const baseUrl = (meta?.overrideBaseUrl && meta?.customBaseUrl?.trim()) || meta?.customBaseUrl?.trim() || builtinMeta?.baseUrl;
    provider = {
      providerKind: builtinMeta?.providerKind ?? model.providerId,
      origin: "user-byok",
      name: builtinMeta?.label ?? model.providerId,
      ...(baseUrl ? { baseUrl } : {}),
      api: resolvePiApiName(builtinMeta?.apiBackend),
      authHeader: builtinMeta?.authScheme === "bearer",
      models: [],
    };
    config.providers[model.providerId] = provider;
  }
  const models = Array.isArray(provider.models) ? provider.models.filter((item: any) => item.id !== model.modelId) : [];

  const previous = Array.isArray(provider.models)
    ? provider.models.find((item: any) => item.id === model.modelId)
    : undefined;
  const reasoningExplicit = model.reasoning !== undefined;
  const reasoning = inferModelReasoningCapability(
    model.modelId,
    model.providerId,
    typeof provider.api === "string" ? provider.api : undefined,
    model.reasoning ?? previous?.reasoning,
    reasoningExplicit,
  );
  const input = model.input ?? previous?.input;
  const cost = model.cost ?? previous?.cost;
  const baseUrl = typeof provider.baseUrl === "string" ? provider.baseUrl : undefined;
  const compat = inferModelCompatHints(
    model.modelId,
    model.providerId,
    baseUrl,
    model.compat ?? previous?.compat,
    reasoning,
  );
  models.push({
    id: model.modelId,
    name: typeof model.name === "string" ? model.name.trim() : "",
    contextWindow: model.contextWindow ?? previous?.contextWindow ?? 128000,
    maxTokens: model.maxTokens ?? previous?.maxTokens ?? 32768,
    reasoning,
    ...(input ? { input } : {}),
    ...(cost ? { cost } : {}),
    ...(compat ? { compat } : {}),
  });
  provider.models = models;
  await writeModelsConfig(config);
  await toggleModelVisibility(model.providerId, model.modelId, true);
  if (hostState?.modelRuntime) {
    try {
      await hostState.modelRuntime.refresh({ allowNetwork: false, providers: [model.providerId] });
    } catch (error) {
      console.error("[app] runtime refresh after save-model failed", error);
    }
  }
}

export async function deleteModel(providerId: string, modelId: string): Promise<void> {
  assertModelMutationAllowed(providerId);
  const config = await readModelsConfig();
  const provider = config.providers[providerId];
  if (provider) provider.models = (provider.models ?? []).filter((item: any) => item.id !== modelId);
  await writeModelsConfig(config);
  invalidateProviderCatalogCache();
  if (hostState?.modelRuntime) {
    try {
      await hostState.modelRuntime.refresh({ allowNetwork: false, providers: [providerId] });
    } catch (error) {
      console.error("[app] runtime refresh after delete-model failed", error);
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
    console.error("[app] failed to restore active model after provider mutation", error);
    hostState.model = undefined;
  }
}

export async function deleteProvider(id: string): Promise<void> {
  assertDeleteProviderAllowed(id);
  const config = await readModelsConfig();
  delete config.providers[id];
  const metaMap = await readProviderMetaMap();
  delete metaMap[id];
  await writeProviderMetaMap(metaMap);
  await writeModelsConfig(config);
  await updateStoredCredential(id, null);
  await syncProviderRuntimeAuthAndEnv();
  invalidateProviderCatalogCache();
  if (hostState?.modelRuntime) {
    try {
      await hostState.modelRuntime.refresh({ allowNetwork: false, providers: [id] });
    } catch (error) {
      console.error("[app] runtime refresh after delete-provider failed", error);
    }
    await restoreActiveModelAfterMutation(id);
  }
}

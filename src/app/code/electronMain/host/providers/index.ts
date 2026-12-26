/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join } from "node:path";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import lockfile from "proper-lockfile";
import { z } from "zod";
import { readStoredCredential } from "@earendil-works/pi-coding-agent";
import type { AgentHostState } from "../../../../platform/agent/node/host/core/stateShape";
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
import { inferModelCompatHints, stripCrossApiCompatHints } from "../context/modelReasoning";

export * from "./modelPolicy";
export * from "./presets";
export * from "./serverCatalog";

export interface ProviderMetaEntry {
  providerKind?: string;
  label?: string;
  enabled?: boolean;
  overrideBaseUrl?: boolean;
  customBaseUrl?: string;
  apiBackend?: string;
  authScheme?: string;
  deploymentName?: string;
  apiVersion?: string;
  region?: string;
  useCredentialChain?: boolean;
  projectId?: string;
  location?: string;
  disabledModels?: string[];
}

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
let hostNinsorHome: () => string = () => "";
const injectedEnvKeys = new Set<string>();

export function installModelConfig(deps: { state: AgentHostState; ninsorAgentHome: () => string }): void {
  if (deps.state) hostState = deps.state;
  if (deps.ninsorAgentHome) hostNinsorHome = deps.ninsorAgentHome;
}

function modelsFile(): string {
  return join(hostNinsorHome(), "models.json");
}

function authFile(): string {
  return join(hostNinsorHome(), "auth.json");
}

function metaFile(): string {
  return join(hostNinsorHome(), "provider-meta.json");
}

async function atomicWrite(file: string, contents: string): Promise<void> {
  const dir = hostNinsorHome();
  await mkdir(dir, { recursive: true, mode: 0o700 });
  try {
    await chmod(dir, 0o700);
  } catch {
    // ignore permission adjustments on Windows
  }
  const release = await lockfile.lock(file, {
    realpath: false,
    stale: 10_000,
    retries: { retries: 5, minTimeout: 25, maxTimeout: 200 },
  });
  try {
    const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(temporary, contents, { encoding: "utf8", mode: 0o600 });
    await rename(temporary, file);
  } finally {
    await release().catch(() => undefined);
  }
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

const providerMetaEntrySchema = z.object({
  providerKind: z.string().optional(),
  label: z.string().optional(),
  enabled: z.boolean().optional(),
  overrideBaseUrl: z.boolean().optional(),
  customBaseUrl: z.string().optional(),
  apiBackend: z.string().optional(),
  authScheme: z.string().optional(),
  deploymentName: z.string().optional(),
  apiVersion: z.string().optional(),
  region: z.string().optional(),
  useCredentialChain: z.boolean().optional(),
  projectId: z.string().optional(),
  location: z.string().optional(),
  disabledModels: z.array(z.string()).optional(),
  testModel: z.string().optional(),
}).strict();

export function parseProviderMetaMap(value: unknown): Record<string, ProviderMetaEntry> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("providerMeta must be an object");
  }
  const result = Object.create(null) as Record<string, ProviderMetaEntry>;
  for (const [providerId, rawEntry] of Object.entries(value)) {
    if (!providerId || providerId === "__proto__" || providerId === "constructor" || providerId === "prototype") {
      throw new Error("providerMeta contains an invalid provider id");
    }
    const parsed = providerMetaEntrySchema.safeParse(rawEntry);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      if (issue?.code === "unrecognized_keys" && issue.keys.length > 0) {
        throw new Error(`providerMeta.${providerId}.${issue.keys[0]} is not supported`);
      }
      if (
        issue?.code === "invalid_type" &&
        issue.path.length > 0 &&
        (issue as { expected?: string }).expected === "boolean"
      ) {
        throw new Error(`providerMeta.${providerId}.${String(issue.path[0])} must be a boolean`);
      }
      throw new Error(`providerMeta.${providerId}: ${issue?.message ?? "invalid entry"}`);
    }
    const { testModel: _ignoredTestModel, ...entry } = parsed.data;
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

// Pi treats models without `input` as text-only and drops user images.
// User-configured models get image input by default until the user opts out.
const DEFAULT_MODEL_INPUT: Array<"text" | "image"> = ["text", "image"];

export async function migrateModelInputCapabilities(): Promise<void> {
  const config = await readModelsConfig();
  let changed = false;
  for (const provider of Object.values(config.providers ?? {})) {
    if (!provider || typeof provider !== "object" || !Array.isArray(provider.models)) continue;
    for (const model of provider.models) {
      if (!model || typeof model !== "object") continue;
      const input = Array.isArray(model.input)
        ? model.input.filter((item: unknown) => item === "text" || item === "image")
        : [];
      if (input.length === 0) {
        model.input = [...DEFAULT_MODEL_INPUT];
        changed = true;
      }
    }
  }
  if (changed) {
    await writeModelsConfig(config);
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
      await runtime?.setRuntimeApiKey?.(id, rec.key.trim()).catch(() => undefined);
    } else {
      await runtime?.removeRuntimeApiKey?.(id).catch(() => undefined);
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

function resolveNinsorApiName(apiBackend?: string, builtinApi?: string): string {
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
    ...(provider.apiBackend !== undefined ? { apiBackend: provider.apiBackend } : {}),
    ...(provider.authScheme !== undefined ? { authScheme: provider.authScheme } : {}),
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
  } else if (provider.overrideBaseUrl === true) {
    nextMeta.overrideBaseUrl = true;
    if (provider.baseUrl !== undefined) {
      const trimmedRawUrl = provider.baseUrl.trim();
      if (trimmedRawUrl) nextMeta.customBaseUrl = trimmedRawUrl;
      else delete nextMeta.customBaseUrl;
    }
  } else if (provider.baseUrl !== undefined) {
    const trimmedRawUrl = provider.baseUrl.trim();
    if (trimmedRawUrl) {
      nextMeta.customBaseUrl = trimmedRawUrl;
    } else {
      delete nextMeta.customBaseUrl;
      delete nextMeta.overrideBaseUrl;
    }
  }
  const explicitBaseUrl = provider.baseUrl?.trim() ?? "";
  const endpointBackend = /\/chat\/completions\/?$/u.test(explicitBaseUrl)
    ? "chat_completions"
    : /\/responses\/?$/u.test(explicitBaseUrl)
      ? "responses"
      : /\/messages\/?$/u.test(explicitBaseUrl)
        ? "messages"
        : undefined;
  if (endpointBackend) {
    nextMeta.apiBackend = endpointBackend;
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
          : resolveNinsorApiName(provider.apiBackend ?? nextMeta.apiBackend ?? builtinMeta?.apiBackend, current.api);
    const resolvedAuthScheme = provider.authScheme ?? nextMeta.authScheme ?? builtinMeta?.authScheme;
    const hasConfiguredSecret = await hasStoredSecret(provider.id);
    const updatedModels = existingModels.map((item: any) => {
      if (!item || typeof item !== "object" || typeof item.id !== "string") return item;
      const strippedCompat = stripCrossApiCompatHints(item.compat, inferredApi);
      const nextCompat = inferModelCompatHints(
        item.id,
        provider.id,
        fallbackUrl,
        strippedCompat,
        Boolean(item.reasoning),
        inferredApi,
      );
      const copy = {
        ...item,
        reasoning: Boolean(item.reasoning),
        reasoningExplicit: true,
      };
      if (nextCompat) copy.compat = nextCompat;
      else delete copy.compat;
      return copy;
    });
    const nextProviderEntry: Record<string, unknown> = {
      ...current,
      providerKind: policyResult.kind,
      origin: policyResult.origin,
      name: nextMeta.label,
      api: inferredApi,
      authHeader:
        resolvedAuthScheme === "x_api_key"
          ? false
          : (hasConfiguredSecret &&
              (resolvedAuthScheme === "bearer" || isChatCompletionsEndpoint || isResponsesEndpoint)),
      models: updatedModels,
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
      api: resolveNinsorApiName(builtinMeta?.apiBackend),
      authHeader: builtinMeta?.authScheme === "bearer",
      models: [],
    };
    config.providers[model.providerId] = provider;
  }
  const models = Array.isArray(provider.models) ? provider.models.filter((item: any) => item.id !== model.modelId) : [];

  const previous = Array.isArray(provider.models)
    ? provider.models.find((item: any) => item.id === model.modelId)
    : undefined;
  const reasoning = model.reasoning !== undefined ? Boolean(model.reasoning) : Boolean(previous?.reasoning);
  const input = model.input ?? previous?.input ?? [...DEFAULT_MODEL_INPUT];
  const cost = model.cost ?? previous?.cost;
  const baseUrl = typeof provider.baseUrl === "string" ? provider.baseUrl : undefined;
  const providerApi = typeof provider.api === "string" ? provider.api : undefined;
  const compat = inferModelCompatHints(
    model.modelId,
    model.providerId,
    baseUrl,
    stripCrossApiCompatHints(model.compat ?? previous?.compat, providerApi),
    reasoning,
    providerApi,
  );
  models.push({
    id: model.modelId,
    name: typeof model.name === "string" ? model.name.trim() : "",
    contextWindow: model.contextWindow ?? previous?.contextWindow ?? 128000,
    maxTokens: model.maxTokens ?? previous?.maxTokens ?? 32768,
    reasoning,
    reasoningExplicit: true,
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

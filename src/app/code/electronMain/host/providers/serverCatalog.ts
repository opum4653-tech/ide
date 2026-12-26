/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join } from "node:path";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { casdoorAuth } from "../../casdoor/casdoorAuth";
import { casdoorResources } from "../../casdoor/casdoorResources";
import {
  createWorkerCasdoorAuthAdapter,
  createWorkerCasdoorResourcesAdapter,
  getWorkerMainBridge,
} from "../../agentSlot/workerBridge";

function resolveCatalogAuth() {
  const bridge = getWorkerMainBridge();
  return bridge ? createWorkerCasdoorAuthAdapter(bridge) : casdoorAuth;
}

function resolveCatalogResources(): typeof casdoorResources {
  const bridge = getWorkerMainBridge();
  return bridge ? (createWorkerCasdoorResourcesAdapter(bridge) as unknown as typeof casdoorResources) : casdoorResources;
}
import type { AgentHostState } from "../../../../platform/agent/node/host/core/stateShape";
import { inferModelCompatHints, inferModelReasoningCapability } from "../context/modelReasoning";
import { SERVER_PROVIDER_ID, invalidateProviderCatalogCache } from "./modelPolicy";

export interface ServerCatalogModelSpec {
  id: string;
  name?: string;
  reasoning?: boolean;
  input?: Array<"text" | "image">;
  contextWindow?: number;
  maxTokens?: number;
  cost?: { input: number; output: number; cacheRead: number; cacheWrite: number };
  compat?: Record<string, unknown>;
}

export interface ServerCatalogSnapshot {
  version: 1;
  providerId: string;
  label: string;
  baseUrl?: string;
  syncedAt: string;
  models: ServerCatalogModelSpec[];
}

export interface ServerCatalogSyncResult {
  ok: boolean;
  status: "unconfigured" | "synced" | "cached" | "error";
  endpointConfigured: boolean;
  modelsCount: number;
  syncedAt?: string;
  error?: string;
}

interface ServerCatalogRuntimeState {
  status: "unconfigured" | "synced" | "cached" | "error";
  syncedAt?: string;
  error?: string;
  modelsCount: number;
}

let hostState: AgentHostState | null = null;
let hostNinsorHome: () => string = () => "";
let detachAuthListener: (() => void) | null = null;
let runtimeStatus: ServerCatalogRuntimeState = {
  status: "unconfigured",
  modelsCount: 0,
};

function sanitizeHttpBaseUrl(raw?: string): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return undefined;
  return trimmed.replace(/\/+$/, "");
}

function resolveCommercialGatewayBaseUrl(
  catalogBaseUrl?: string,
  cachedBaseUrl?: string,
): string | undefined {
  const fromCatalog = sanitizeHttpBaseUrl(catalogBaseUrl);
  if (fromCatalog) return fromCatalog;
  const fromEnv = sanitizeHttpBaseUrl(process.env.APP_SERVER_BASE_URL);
  if (fromEnv) return fromEnv;
  const fromCache = sanitizeHttpBaseUrl(cachedBaseUrl);
  if (fromCache) return fromCache;
  const resourceApiBase = sanitizeHttpBaseUrl(process.env.APP_CASDOOR_RESOURCE_API_URL);
  return resourceApiBase ? `${resourceApiBase}/v1` : undefined;
}

export function installServerCatalog(deps: { state: AgentHostState; ninsorAgentHome: () => string }): void {
  if (deps.state) hostState = deps.state;
  if (deps.ninsorAgentHome) hostNinsorHome = deps.ninsorAgentHome;
  detachAuthListener?.();
  detachAuthListener = resolveCatalogAuth().onStatusChange((kind) => {
    const runtime = hostState?.modelRuntime ?? null;
    if (kind === "logout" || kind === "session-invalidated" || kind === "member-revoked") {
      if (!serverCatalogEndpoint()) {
        runtime?.unregisterProvider?.(SERVER_PROVIDER_ID);
        hostState?.providerRegistry.delete(SERVER_PROVIDER_ID);
        invalidateProviderCatalogCache();
        runtimeStatus = {
          status: isServerCatalogConfigured() ? "cached" : "unconfigured",
          modelsCount: 0,
        };
        return;
      }
      void hydrateCachedServerCatalog(runtime);
      return;
    }
    if (kind === "login" || kind === "refresh" || kind === "tenant-switch" || kind === "config-change") {
      void hydrateCachedServerCatalog(runtime).then(() => syncServerModelsCatalog()).catch(() => undefined);
    }
  });
}

function serverModelsFile(): string {
  return join(hostNinsorHome(), "serverModels.json");
}

function serverCatalogEndpoint(): string | undefined {
  const configured = process.env.APP_SERVER_MODELS_URL?.trim();
  return configured && /^https?:\/\//i.test(configured) ? configured : undefined;
}

export function isServerCatalogConfigured(): boolean {
  if (serverCatalogEndpoint()) return true;
  const authStatus = resolveCatalogAuth().status();
  return Boolean(authStatus.config.configured && process.env.APP_CASDOOR_RESOURCE_API_URL?.trim());
}

export function getServerCatalogStatus(): ServerCatalogRuntimeState & { endpointConfigured: boolean } {
  return {
    ...runtimeStatus,
    endpointConfigured: isServerCatalogConfigured(),
  };
}

export async function readCachedServerCatalog(): Promise<ServerCatalogSnapshot | null> {
  if (!hostNinsorHome()) return null;
  try {
    const raw = JSON.parse(await readFile(serverModelsFile(), "utf8")) as Partial<ServerCatalogSnapshot>;
    if (!raw || !Array.isArray(raw.models)) return null;
    return {
      version: 1,
      providerId: SERVER_PROVIDER_ID,
      label: typeof raw.label === "string" && raw.label.trim() ? raw.label : "App Server",
      ...(typeof raw.baseUrl === "string" && raw.baseUrl.trim() ? { baseUrl: raw.baseUrl.trim() } : {}),
      syncedAt: typeof raw.syncedAt === "string" ? raw.syncedAt : new Date(0).toISOString(),
      models: raw.models.filter((item): item is ServerCatalogModelSpec => Boolean(item && typeof item.id === "string" && item.id.trim())),
    };
  } catch {
    return null;
  }
}

async function writeCachedServerCatalog(snapshot: ServerCatalogSnapshot): Promise<void> {
  if (!hostNinsorHome()) return;
  await mkdir(hostNinsorHome(), { recursive: true, mode: 0o700 });
  const target = serverModelsFile();
  const temp = `${target}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temp, `${JSON.stringify(snapshot, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  await rename(temp, target);
}

function normalizeServerModelEntry(entry: unknown): ServerCatalogModelSpec | null {
  if (!entry || typeof entry !== "object") return null;
  const record = entry as Record<string, unknown>;
  const id = typeof record.id === "string" && record.id.trim()
    ? record.id.trim()
    : (typeof record.modelId === "string" && record.modelId.trim() ? record.modelId.trim() : "");
  if (!id) return null;

  const name = typeof record.name === "string" && record.name.trim()
    ? record.name.trim()
    : (typeof record.displayName === "string" && record.displayName.trim() ? record.displayName.trim() : id);
  const input = Array.isArray(record.input)
    ? record.input.filter((item): item is "text" | "image" => item === "text" || item === "image")
    : undefined;
  const cost = record.cost && typeof record.cost === "object"
    ? {
        input: Number((record.cost as Record<string, unknown>).input ?? 0) || 0,
        output: Number((record.cost as Record<string, unknown>).output ?? 0) || 0,
        cacheRead: Number((record.cost as Record<string, unknown>).cacheRead ?? 0) || 0,
        cacheWrite: Number((record.cost as Record<string, unknown>).cacheWrite ?? 0) || 0,
      }
    : { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

  const reasoning = inferModelReasoningCapability(
    id,
    SERVER_PROVIDER_ID,
    "openai-completions",
    typeof record.reasoning === "boolean" ? record.reasoning : undefined,
  );
  const rawCompat = record.compat && typeof record.compat === "object"
    ? (record.compat as Record<string, unknown>)
    : undefined;
  const compat = inferModelCompatHints(id, SERVER_PROVIDER_ID, undefined, rawCompat, reasoning);

  return {
    id,
    name,
    reasoning,
    ...(input && input.length > 0 ? { input } : { input: ["text"] }),
    cost,
    contextWindow: typeof record.contextWindow === "number" && Number.isFinite(record.contextWindow) ? record.contextWindow : 128000,
    maxTokens: typeof record.maxTokens === "number" && Number.isFinite(record.maxTokens) ? record.maxTokens : 16384,
    ...(compat ? { compat } : {}),
  };
}

export function registerServerCatalogOnRuntime(
  runtime: ModelRuntime | null,
  snapshot: ServerCatalogSnapshot | null,
): void {
  if (!runtime || !snapshot || snapshot.models.length === 0 || !snapshot.baseUrl) return;
  invalidateProviderCatalogCache();
  const accessToken = resolveCatalogAuth().getAccessToken();
  runtime.registerProvider(SERVER_PROVIDER_ID, {
    baseUrl: snapshot.baseUrl,
    apiKey: accessToken || "app-session",
    api: "openai-completions",
    authHeader: true,
    models: snapshot.models.map((model) => {
      const reasoning = inferModelReasoningCapability(model.id, SERVER_PROVIDER_ID, "openai-completions", model.reasoning);
      const compat = inferModelCompatHints(model.id, SERVER_PROVIDER_ID, snapshot.baseUrl, model.compat, reasoning);
      return {
        id: model.id,
        name: model.name ?? model.id,
        reasoning,
        input: model.input ?? ["text"],
        cost: model.cost ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: model.contextWindow ?? 128000,
        maxTokens: model.maxTokens ?? 16384,
        ...(compat ? { compat } : {}),
      };
    }),
  });
  if (hostState) {
    hostState.providerRegistry.set(SERVER_PROVIDER_ID, {
      id: SERVER_PROVIDER_ID,
      source: "builtin",
      registeredAt: Date.now(),
    });
  }
}

export async function hydrateCachedServerCatalog(runtime: ModelRuntime | null): Promise<ServerCatalogSnapshot | null> {
  const cached = await readCachedServerCatalog();
  if (!cached) {
    runtimeStatus = {
      status: isServerCatalogConfigured() ? "error" : "unconfigured",
      modelsCount: 0,
    };
    return null;
  }
  const healedBaseUrl = cached.baseUrl ?? resolveCommercialGatewayBaseUrl(undefined, undefined);
  const effectiveSnapshot: ServerCatalogSnapshot = healedBaseUrl
    ? { ...cached, baseUrl: healedBaseUrl }
    : cached;
  registerServerCatalogOnRuntime(runtime, effectiveSnapshot);
  runtimeStatus = {
    status: "cached",
    syncedAt: effectiveSnapshot.syncedAt,
    modelsCount: effectiveSnapshot.models.length,
  };
  return effectiveSnapshot;
}

export async function syncServerModelsCatalog(
  fetchImpl: typeof fetch = fetch,
): Promise<ServerCatalogSyncResult> {
  const endpoint = serverCatalogEndpoint();
  const runtime = hostState?.modelRuntime ?? null;

  if (!endpoint) {
    try {
      const commercial = await resolveCatalogResources().getCommercialModelCatalog();
      if ("configured" in commercial) {
        const cached = await hydrateCachedServerCatalog(runtime);
        if (cached) {
          return {
            ok: true,
            status: "cached",
            endpointConfigured: false,
            modelsCount: cached.models.length,
            syncedAt: cached.syncedAt,
          };
        }
        runtimeStatus = { status: "unconfigured", modelsCount: 0 };
        return {
          ok: true,
          status: "unconfigured",
          endpointConfigured: false,
          modelsCount: 0,
        };
      }
      const priorCached = await readCachedServerCatalog();
      const models = commercial.models
        .filter((entry) => entry.sellable !== false)
        .map((entry) => {
          const item = entry as { id: string; displayName?: string; name?: string };
          return normalizeServerModelEntry({ id: item.id, name: item.displayName ?? item.name ?? item.id });
        })
        .filter((entry): entry is ServerCatalogModelSpec => entry !== null);
      const baseUrl = resolveCommercialGatewayBaseUrl(commercial.baseUrl, priorCached?.baseUrl);
      if (models.length > 0 && !baseUrl) {
        throw new Error("Server model catalog gateway baseUrl is unavailable");
      }
      const snapshot: ServerCatalogSnapshot = {
        version: 1,
        providerId: SERVER_PROVIDER_ID,
        label: "App Server",
        ...(baseUrl ? { baseUrl } : {}),
        syncedAt: new Date().toISOString(),
        models,
      };
      await writeCachedServerCatalog(snapshot);
      registerServerCatalogOnRuntime(runtime, snapshot);
      runtimeStatus = { status: "synced", syncedAt: snapshot.syncedAt, modelsCount: snapshot.models.length };
      return {
        ok: true,
        status: "synced",
        endpointConfigured: true,
        modelsCount: snapshot.models.length,
        syncedAt: snapshot.syncedAt,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      runtimeStatus = { status: "error", error: message, modelsCount: runtimeStatus.modelsCount, syncedAt: runtimeStatus.syncedAt };
      return {
        ok: false,
        status: "error",
        endpointConfigured: isServerCatalogConfigured(),
        modelsCount: runtimeStatus.modelsCount,
        syncedAt: runtimeStatus.syncedAt,
        error: message,
      };
    }
  }

  try {
    const token = resolveCatalogAuth().getAccessToken();
    const headers: Record<string, string> = {
      Accept: "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
    const response = await fetchImpl(endpoint, { headers, signal: AbortSignal.timeout(10_000) });
    if (!response.ok) {
      throw new Error(`Server model catalog request failed (${response.status})`);
    }
    const body = (await response.json()) as {
      label?: string;
      baseUrl?: string;
      models?: unknown[];
      data?: unknown[];
    };
    const rawList = Array.isArray(body.models) ? body.models : (Array.isArray(body.data) ? body.data : []);
    const models = rawList
      .map(normalizeServerModelEntry)
      .filter((entry): entry is ServerCatalogModelSpec => entry !== null);

    const baseUrl = typeof body.baseUrl === "string" && /^https?:\/\//i.test(body.baseUrl.trim())
      ? body.baseUrl.trim().replace(/\/+$/, "")
      : endpoint.replace(/\/models\/?$/i, "");

    const snapshot: ServerCatalogSnapshot = {
      version: 1,
      providerId: SERVER_PROVIDER_ID,
      label: typeof body.label === "string" && body.label.trim() ? body.label.trim() : "App Server",
      baseUrl,
      syncedAt: new Date().toISOString(),
      models,
    };
    await writeCachedServerCatalog(snapshot);
    registerServerCatalogOnRuntime(runtime, snapshot);
    runtimeStatus = {
      status: "synced",
      syncedAt: snapshot.syncedAt,
      modelsCount: snapshot.models.length,
    };
    return {
      ok: true,
      status: "synced",
      endpointConfigured: true,
      modelsCount: snapshot.models.length,
      syncedAt: snapshot.syncedAt,
    };
  } catch (error) {
    const cached = await hydrateCachedServerCatalog(runtime);
    const message = error instanceof Error ? error.message : String(error);
    runtimeStatus = {
      status: cached ? "cached" : "error",
      syncedAt: cached?.syncedAt,
      modelsCount: cached?.models.length ?? 0,
      error: message,
    };
    return {
      ok: false,
      status: cached ? "cached" : "error",
      endpointConfigured: true,
      modelsCount: cached?.models.length ?? 0,
      syncedAt: cached?.syncedAt,
      error: message,
    };
  }
}

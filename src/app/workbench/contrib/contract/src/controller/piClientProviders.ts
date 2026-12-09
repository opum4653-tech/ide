/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { invoke } from "@app/platform/electron-api";

export type ProviderKind =
  | "anthropic"
  | "openai"
  | "google"
  | "google-vertex"
  | "azure-openai-responses"
  | "amazon-bedrock"
  | "deepseek"
  | "xai"
  | "openrouter"
  | "groq"
  | "mistral"
  | "together"
  | "fireworks"
  | "cerebras"
  | "qwen"
  | "minimax"
  | "minimax_openai"
  | "minimax_cn"
  | "moonshotai"
  | "huggingface"
  | "ollama"
  | "lmstudio"
  | "vllm"
  | "new_api"
  | "orcarouter"
  | "sandbase"
  | "pi"
  | "custom"
  | "custom_anthropic";

export type ApiBackend =
  | "chat_completions"
  | "responses"
  | "messages"
  | "google_genai"
  | "bedrock_converse"
  | "azure_responses"
  | "vertex_ai";

export type AuthScheme = "bearer" | "x_api_key" | "aws_sigv4" | "gcp_adc" | "azure_key";

export type ModelInputModality = "text" | "image";

export interface ModelCostSpec {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface ModelCompatSpec {
  supportsStore?: boolean;
  supportsDeveloperRole?: boolean;
  supportsReasoningEffort?: boolean;
  supportsUsageInStreaming?: boolean;
  supportsFinishReason?: boolean;
  maxTokensField?: "max_completion_tokens" | "max_tokens";
  requiresReasoningContentOnAssistantMessages?: boolean;
  thinkingFormat?: "openai" | "openrouter" | "deepseek";
}

export type ProviderOrigin = "server" | "user-byok";

export interface ModelGovernancePolicy {
  serverProviderId: string;
  allowedUserByokKinds: readonly string[];
  maxUserByokProviders: number;
  userByokCount: number;
  serverConfigured: boolean;
  serverStatus: "unconfigured" | "synced" | "cached" | "error";
  serverSyncedAt?: string;
  serverError?: string;
}

export interface ServerCatalogSyncResult {
  ok: boolean;
  status: "unconfigured" | "synced" | "cached" | "error";
  endpointConfigured: boolean;
  modelsCount: number;
  syncedAt?: string;
  error?: string;
}

export interface ModelProviderEntry {
  id: string;
  providerKind: ProviderKind;
  origin?: ProviderOrigin;
  editable?: boolean;
  builtin?: boolean;
  enabled?: boolean;
  hasStoredSecret?: boolean;
  label?: string;
  apiKey?: string;
  baseUrl?: string;
  overrideBaseUrl?: boolean;
  apiBackend?: ApiBackend;
  authScheme?: AuthScheme;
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
  source?: string;
}

export interface ModelEntry {
  modelId: string;
  providerId: string;
  name?: string;
  contextWindow?: number;
  maxTokens?: number;
  reasoning?: boolean;
  input?: ModelInputModality[];
  cost?: ModelCostSpec;
  compat?: ModelCompatSpec;
  enabled?: boolean;
  builtin?: boolean;
}

export interface ProviderListModel {
  providers: ModelProviderEntry[];
  models: ModelEntry[];
  policy?: ModelGovernancePolicy;
}

export interface ModelOptionRow {
  id: string;
  label: string;
  providerKind: ProviderKind;
  providerId: string;
  apiBackend?: ApiBackend;
  enabled?: boolean;
  reasoning?: boolean;
  contextWindow?: number;
  cost?: ModelCostSpec;
}

export interface ProviderBenchmarkResult {
  ok: boolean;
  providerId: string;
  modelId?: string;
  ttftMs: number;
  totalMs: number;
  tokensPerSec?: number;
  httpStatus?: number;
  error?: string;
  checkedAt: string;
}

export function flattenModels(list: ProviderListModel, includeDisabled = false): ModelOptionRow[] {
  const providerMap = new Map<string, ModelProviderEntry>();
  for (const provider of list.providers) {
    providerMap.set(provider.id, provider);
  }
  const rows: ModelOptionRow[] = [];
  for (const m of list.models) {
    const provider = providerMap.get(m.providerId);
    if (!includeDisabled) {
      if (m.enabled === false) continue;
      if (provider?.enabled === false) continue;
    }
    rows.push({
      id: `${m.providerId}/${m.modelId}`,
      label: m.name || m.modelId,
      providerKind: (provider?.providerKind ?? "custom") as ProviderKind,
      providerId: m.providerId,
      apiBackend: provider?.apiBackend,
      enabled: m.enabled !== false,
      reasoning: m.reasoning,
      contextWindow: m.contextWindow,
      cost: m.cost,
    });
  }
  return rows;
}

export async function providersList(): Promise<ProviderListModel> {
  return invoke<ProviderListModel>("agent:providers-list");
}

export async function providersPolicy(): Promise<ModelGovernancePolicy> {
  return invoke<ModelGovernancePolicy>("agent:providers-policy");
}

export async function providersSyncServer(): Promise<ServerCatalogSyncResult> {
  return invoke<ServerCatalogSyncResult>("agent:providers-sync-server");
}

export async function providersSaveProvider(provider: ModelProviderEntry): Promise<void> {
  await invoke<void>("agent:providers-save-provider", { provider });
}

export async function providersSaveModel(model: ModelEntry): Promise<void> {
  await invoke<void>("agent:providers-save-model", { model });
}

export async function providersDeleteProvider(id: string): Promise<void> {
  await invoke<void>("agent:providers-delete-provider", { id });
}

export async function providersDeleteModel(providerId: string, modelId: string): Promise<void> {
  await invoke<void>("agent:providers-delete-model", { providerId, modelId });
}

export async function providersToggleModel(providerId: string, modelId: string, enabled: boolean): Promise<void> {
  await invoke<void>("agent:providers-toggle-model", { providerId, modelId, enabled });
}

export async function providersBenchmark(providerId: string, modelId?: string): Promise<ProviderBenchmarkResult> {
  return invoke<ProviderBenchmarkResult>("agent:providers-benchmark", {
    providerId,
    ...(modelId ? { modelId } : {}),
  });
}

export interface FetchedModel {
  id: string;
  ownedBy?: string;
}

export async function providersFetchModels(
  providerKind: ProviderKind,
  apiKey?: string,
  baseUrl?: string,
  providerId?: string,
): Promise<FetchedModel[]> {
  return invoke<FetchedModel[]>("agent:providers-fetch-models", {
    providerKind,
    apiKey: apiKey ?? null,
    baseUrl: baseUrl ?? null,
    providerId: providerId ?? null,
  });
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { invoke } from "@ninide/platform/electron-api";

export type ProviderKind =
  | "anthropic"
  | "openai"
  | "pi"
  | "deepseek"
  | "qwen"
  | "minimax"
  | "minimax_openai"
  | "new_api"
  | "orcarouter"
  | "sandbase"
  | "minimax_cn"
  | "custom"
  | "custom_anthropic";

export type ApiBackend = "chat_completions" | "responses" | "messages";

export type AuthScheme = "bearer" | "x_api_key";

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
  label?: string;
   
  apiKey?: string;
  baseUrl?: string;
  apiBackend?: ApiBackend;
  authScheme?: AuthScheme;
   
  contextWindow?: number;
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
}

export function flattenModels(list: ProviderListModel): ModelOptionRow[] {
  return list.models.map((m) => {
    const provider = list.providers.find((p) => p.id === m.providerId);
    return {
      id: `${m.providerId}/${m.modelId}`,
      label: m.name || m.modelId,
      providerKind: (provider?.providerKind ?? "custom") as ProviderKind,
      providerId: m.providerId,
      apiBackend: provider?.apiBackend,
    };
  });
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

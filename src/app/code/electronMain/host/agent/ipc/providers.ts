/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain } from "electron";

import {
  enumValue,
  httpUrl,
  modelId,
  optionalFiniteInteger,
  optionalFiniteNumber,
  optionalString,
  optionalStringArray,
  providerId,
  recordValue,
  requiredBoolean,
  requiredString,
} from "../../../ipc/validation";
import type { AgentHostIpcDeps } from "./agentHostDeps";
import { emitRendererEvent } from "./agentHostProxy";
import { findBuiltinProviderMeta, getStoredApiKey, readAuthFileMap, readModelsConfig, readProviderMetaMap } from "../providers";

const ANTHROPIC_MESSAGES_KINDS = new Set([
  "anthropic",
  "custom_anthropic",
  "minimax",
  "minimax_cn",
]);

const API_BACKENDS = [
  "messages",
  "responses",
  "chat_completions",
  "google_genai",
  "bedrock_converse",
  "azure_responses",
  "vertex_ai",
] as const;

const AUTH_SCHEMES = ["bearer", "x_api_key", "aws_sigv4", "gcp_adc", "azure_key"] as const;

function normalizeModelInput(value: unknown): Array<"text" | "image"> | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length === 0) throw new Error("model.input must be a non-empty array");
  return value.map((entry, idx) => enumValue(entry, `model.input[${idx}]`, ["text", "image"] as const));
}

function normalizeModelCost(value: unknown): { input: number; output: number; cacheRead: number; cacheWrite: number } | undefined {
  if (value === undefined) return undefined;
  const cost = recordValue(value, "model.cost");
  return {
    input: optionalFiniteNumber(cost.input, "model.cost.input", 0, 0, 1_000_000),
    output: optionalFiniteNumber(cost.output, "model.cost.output", 0, 0, 1_000_000),
    cacheRead: optionalFiniteNumber(cost.cacheRead, "model.cost.cacheRead", 0, 0, 1_000_000),
    cacheWrite: optionalFiniteNumber(cost.cacheWrite, "model.cost.cacheWrite", 0, 0, 1_000_000),
  };
}

function normalizeModelCompat(value: unknown): Record<string, unknown> | undefined {
  if (value === undefined) return undefined;
  const compat = recordValue(value, "model.compat");
  return {
    ...(compat.supportsStore === undefined ? {} : { supportsStore: Boolean(compat.supportsStore) }),
    ...(compat.supportsDeveloperRole === undefined ? {} : { supportsDeveloperRole: Boolean(compat.supportsDeveloperRole) }),
    ...(compat.supportsReasoningEffort === undefined ? {} : { supportsReasoningEffort: Boolean(compat.supportsReasoningEffort) }),
    ...(compat.supportsUsageInStreaming === undefined ? {} : { supportsUsageInStreaming: Boolean(compat.supportsUsageInStreaming) }),
    ...(compat.supportsFinishReason === undefined ? {} : { supportsFinishReason: Boolean(compat.supportsFinishReason) }),
    ...(compat.requiresReasoningContentOnAssistantMessages === undefined
      ? {}
      : { requiresReasoningContentOnAssistantMessages: Boolean(compat.requiresReasoningContentOnAssistantMessages) }),
    ...(compat.maxTokensField === undefined
      ? {}
      : { maxTokensField: enumValue(compat.maxTokensField, "model.compat.maxTokensField", ["max_completion_tokens", "max_tokens"] as const) }),
    ...(compat.thinkingFormat === undefined
      ? {}
      : { thinkingFormat: enumValue(compat.thinkingFormat, "model.compat.thinkingFormat", ["openai", "openrouter", "deepseek"] as const) }),
  };
}

function isKeylessProviderKind(kind?: string): boolean {
  return kind === "ollama" || kind === "lmstudio" || kind === "vllm" || kind === "amazon-bedrock" || kind === "google-vertex";
}

export function registerProvidersIpc(deps: AgentHostIpcDeps): void {
  const { agentHost, ensureAgentHost } = deps;

  ipcMain.handle("agent:providers-policy", async () => {
    await ensureAgentHost();
    return agentHost.getModelGovernancePolicy();
  });

  ipcMain.handle("agent:providers-sync-server", async () => {
    await ensureAgentHost();
    const result = await agentHost.syncServerModelsCatalog();
    emitRendererEvent("app://providers-changed", { reason: "server-synced" });
    return result;
  });

  ipcMain.handle("agent:providers-save-provider", async (_e, args: unknown) => {
    await ensureAgentHost();
    const input = recordValue(args, "provider save payload");
    const provider = recordValue(input.provider, "provider");
    const rawBaseUrl = typeof provider.baseUrl === "string" ? provider.baseUrl.trim() : undefined;
    const rawApiKey = typeof provider.apiKey === "string" ? provider.apiKey : undefined;
    const rawAccessKey = typeof provider.accessKeyId === "string" ? provider.accessKeyId : undefined;
    const rawSecretKey = typeof provider.secretAccessKey === "string" ? provider.secretAccessKey : undefined;

    const normalized = {
      ...provider,
      id: providerId(provider.id),
      providerKind: requiredString(provider.providerKind, "providerKind"),
      ...(provider.label === undefined || typeof provider.label !== "string" || !provider.label.trim() ? {} : { label: provider.label.trim() }),
      ...(rawApiKey === undefined ? {} : { apiKey: rawApiKey }),
      ...(rawBaseUrl === undefined ? {} : { baseUrl: rawBaseUrl ? httpUrl(rawBaseUrl, "baseUrl") : "" }),
      ...(provider.overrideBaseUrl === undefined ? {} : { overrideBaseUrl: Boolean(provider.overrideBaseUrl) }),
      ...(provider.enabled === undefined ? {} : { enabled: Boolean(provider.enabled) }),
      ...(provider.apiBackend === undefined ? {} : { apiBackend: enumValue(provider.apiBackend, "apiBackend", API_BACKENDS) }),
      ...(provider.authScheme === undefined ? {} : { authScheme: enumValue(provider.authScheme, "authScheme", AUTH_SCHEMES) }),
      ...(provider.contextWindow === undefined ? {} : { contextWindow: optionalFiniteInteger(provider.contextWindow, "contextWindow", 128000, 1, 10_000_000) }),
      ...(typeof provider.deploymentName === "string" ? { deploymentName: provider.deploymentName.trim() } : {}),
      ...(typeof provider.apiVersion === "string" ? { apiVersion: provider.apiVersion.trim() } : {}),
      ...(typeof provider.region === "string" ? { region: provider.region.trim() } : {}),
      ...(rawAccessKey === undefined ? {} : { accessKeyId: rawAccessKey }),
      ...(rawSecretKey === undefined ? {} : { secretAccessKey: rawSecretKey }),
      ...(provider.useCredentialChain === undefined ? {} : { useCredentialChain: Boolean(provider.useCredentialChain) }),
      ...(typeof provider.projectId === "string" ? { projectId: provider.projectId.trim() } : {}),
      ...(typeof provider.location === "string" ? { location: provider.location.trim() } : {}),
      ...(provider.disabledModels === undefined ? {} : { disabledModels: optionalStringArray(provider.disabledModels, "disabledModels") ?? [] }),
    };
    const result = await agentHost.saveProvider(normalized as never);
    emitRendererEvent("app://providers-changed", { reason: "provider-saved", id: normalized.id });
    return result;
  });

  ipcMain.handle("agent:providers-toggle-model", async (_e, args: unknown) => {
    await ensureAgentHost();
    const input = recordValue(args, "toggle model payload");
    const pid = providerId(input.providerId);
    const mid = modelId(input.modelId);
    const enabled = requiredBoolean(input.enabled, "enabled");
    await agentHost.toggleModelVisibility(pid, mid, enabled);
    emitRendererEvent("app://providers-changed", { reason: "model-toggled", providerId: pid, modelId: mid, enabled });
  });

  ipcMain.handle("agent:providers-save-model", async (_e, args: unknown) => {
    await ensureAgentHost();
    const input = recordValue(args, "model save payload");
    const model = recordValue(input.model, "model");
    const savedModel = await agentHost.saveModel({
      ...model,
      providerId: providerId(model.providerId),
      modelId: modelId(model.modelId),
      ...(model.name === undefined ? {} : { name: typeof model.name === "string" ? model.name.trim() : "" }),
      ...(model.contextWindow === undefined ? {} : { contextWindow: optionalFiniteInteger(model.contextWindow, "contextWindow", 128000, 1, 10_000_000) }),
      ...(model.maxTokens === undefined ? {} : { maxTokens: optionalFiniteInteger(model.maxTokens, "maxTokens", 32768, 1, 2_000_000) }),
      ...(model.reasoning === undefined ? {} : { reasoning: Boolean(model.reasoning) }),
      ...(model.input === undefined ? {} : { input: normalizeModelInput(model.input) }),
      ...(model.cost === undefined ? {} : { cost: normalizeModelCost(model.cost) }),
      ...(model.compat === undefined ? {} : { compat: normalizeModelCompat(model.compat) }),
    });
    emitRendererEvent("app://providers-changed", { reason: "model-saved" });
    return savedModel;
  });

  ipcMain.handle("agent:providers-delete-provider", async (_e, args: unknown) => {
    await ensureAgentHost();
    const deleted = await agentHost.deleteProvider(providerId(recordValue(args, "provider delete payload").id));
    emitRendererEvent("app://providers-changed", { reason: "provider-deleted" });
    return deleted;
  });

  ipcMain.handle("agent:providers-delete-model", async (_e, args: unknown) => {
    await ensureAgentHost();
    const input = recordValue(args, "model delete payload");
    const deletedModel = await agentHost.deleteModel(providerId(input.providerId), modelId(input.modelId));
    emitRendererEvent("app://providers-changed", { reason: "model-deleted" });
    return deletedModel;
  });

  ipcMain.handle("agent:providers-fetch-models", async (_e, args: unknown) => {
    await ensureAgentHost();
    const input = recordValue(args, "model discovery payload");
    const providerKind = optionalString(input.providerKind, "providerKind");
    const rawProviderId = optionalString(input.providerId, "providerId");
    const meta = rawProviderId ? (await readProviderMetaMap())[rawProviderId] : undefined;
    const preset = findBuiltinProviderMeta(rawProviderId || providerKind || "");
    const rawBaseUrl = optionalString(input.baseUrl, "baseUrl") ?? meta?.customBaseUrl ?? preset?.baseUrl;
    if (!rawBaseUrl) throw new Error("baseUrl must be configured to fetch remote models");
    const baseUrl = httpUrl(rawBaseUrl, "baseUrl");

    const directKey = optionalString(input.apiKey, "apiKey");
    const apiKey = directKey && !directKey.startsWith("•")
      ? directKey
      : (rawProviderId ? await getStoredApiKey(providerId(rawProviderId)) : undefined);
    if (!apiKey && !isKeylessProviderKind(providerKind)) {
      throw new Error("apiKey must be a non-empty string");
    }

    const normalizedBase = baseUrl.replace(/\/$/, "");
    if (providerKind === "google") {
      const response = await fetch(`${normalizedBase}/v1beta/models?key=${encodeURIComponent(apiKey ?? "")}`, {
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error(`Google model catalog request failed (${response.status})`);
      const payload = await response.json() as { models?: Array<{ name?: string; displayName?: string }> };
      return (payload.models ?? []).flatMap((m) => {
        const id = m.name?.replace(/^models\//u, "");
        return id ? [{ id, ownedBy: "google" }] : [];
      });
    }

    const isAnthropic = providerKind !== undefined && ANTHROPIC_MESSAGES_KINDS.has(providerKind);
    const headers: Record<string, string> = isAnthropic
      ? { "x-api-key": apiKey ?? "", "anthropic-version": "2023-06-01" }
      : (apiKey ? { Authorization: `Bearer ${apiKey}` } : {});

    if (isAnthropic) {
      const probe = await fetch(`${normalizedBase}/v1/messages/count_tokens`, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({
          model: "claude-haiku-4-5",
          messages: [{ role: "user", content: "hi" }],
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (probe.status === 401 || probe.status === 403) {
        throw new Error(`Model catalog request failed (${probe.status})`);
      }
      const modelsRes = await fetch(`${normalizedBase}/v1/models`, {
        headers,
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null);
      if (modelsRes?.ok) {
        const payload = await modelsRes.json() as { data?: Array<{ id: string; display_name?: string }> };
        return (payload.data ?? []).map((model) => ({ id: model.id, ownedBy: "anthropic" }));
      }
      return [];
    }

    const modelsBase = normalizedBase.replace(/\/(?:chat\/completions|responses|messages)$/u, "");
    const modelsUrl = modelsBase.endsWith("/models") ? modelsBase : `${modelsBase}/models`;
    const response = await fetch(modelsUrl, { headers, signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`Model catalog request failed (${response.status})`);
    const payload = await response.json() as { data?: Array<{ id: string; owned_by?: string }> };
    return (payload.data ?? []).map((model) => ({ id: model.id, ownedBy: model.owned_by }));
  });

  ipcMain.handle("agent:providers-benchmark", async (_e, args: unknown) => {
    await ensureAgentHost();
    const input = recordValue(args, "provider benchmark payload");
    const pid = providerId(input.providerId);
    const targetModelId = optionalString(input.modelId, "modelId");
    const config = await readModelsConfig();
    const meta = (await readProviderMetaMap())[pid];
    const preset = findBuiltinProviderMeta(pid);
    const storedEntry = (config.providers[pid] as Record<string, unknown> | undefined) ?? {};
    const baseUrl = meta?.customBaseUrl || (storedEntry.baseUrl as string | undefined) || preset?.baseUrl;
    const apiKey = await getStoredApiKey(pid);
    const startedAt = Date.now();
    if (!baseUrl) {
      return {
        ok: false,
        providerId: pid,
        ...(targetModelId ? { modelId: targetModelId } : {}),
        ttftMs: 0,
        totalMs: Date.now() - startedAt,
        error: "No HTTP base URL configured for endpoint benchmark.",
        checkedAt: new Date().toISOString(),
      };
    }
    const normalized = baseUrl.replace(/\/$/, "");
    const kind = meta?.providerKind ?? preset?.providerKind ?? pid;
    try {
      const headers: Record<string, string> = ANTHROPIC_MESSAGES_KINDS.has(kind)
        ? { "x-api-key": apiKey ?? "", "anthropic-version": "2023-06-01", "content-type": "application/json" }
        : (apiKey ? { Authorization: `Bearer ${apiKey}`, "content-type": "application/json" } : { "content-type": "application/json" });
      const normalizedBase = normalized.replace(/\/(?:chat\/completions|responses|messages)$/u, "");
      const probeUrl = kind === "google"
        ? `${normalized}/v1beta/models?key=${encodeURIComponent(apiKey ?? "")}`
        : ANTHROPIC_MESSAGES_KINDS.has(kind)
          ? `${normalizedBase}/v1/messages/count_tokens`
          : `${normalizedBase}/models`;
      const response = await fetch(probeUrl, {
        method: ANTHROPIC_MESSAGES_KINDS.has(kind) ? "POST" : "GET",
        headers,
        ...(ANTHROPIC_MESSAGES_KINDS.has(kind)
          ? { body: JSON.stringify({ model: targetModelId || "claude-haiku-4-5", messages: [{ role: "user", content: "ping" }] }) }
          : {}),
        signal: AbortSignal.timeout(10_000),
      });
      const ttftMs = Date.now() - startedAt;
      await response.text().catch(() => "");
      const totalMs = Date.now() - startedAt;
      return {
        ok: response.ok,
        providerId: pid,
        ...(targetModelId ? { modelId: targetModelId } : {}),
        ttftMs,
        totalMs,
        httpStatus: response.status,
        ...(response.ok ? {} : { error: `HTTP ${response.status} ${response.statusText}`.trim() }),
        checkedAt: new Date().toISOString(),
      };
    } catch (error) {
      return {
        ok: false,
        providerId: pid,
        ...(targetModelId ? { modelId: targetModelId } : {}),
        ttftMs: 0,
        totalMs: Date.now() - startedAt,
        error: error instanceof Error ? error.message : String(error),
        checkedAt: new Date().toISOString(),
      };
    }
  });
}

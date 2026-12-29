/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenAI } from "@google/genai";
import { ipcMain } from "electron";
import { LRUCache } from "lru-cache";
import OpenAI from "openai";
import { Throttler } from "../../../../base/common/async.js";
import { invalidateProviderCatalogCache } from "./agentInfo";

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
} from "../validation";
import type { AgentHostIpcDeps } from "./agentHostDeps";
import { emitRendererEvent } from "./agentHostProxy";
import { findBuiltinProviderMeta, getStoredApiKey, readAuthFileMap, readModelsConfig, readProviderMetaMap } from "../../../../platform/agent/node/providers";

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
      : { thinkingFormat: enumValue(compat.thinkingFormat, "model.compat.thinkingFormat", ["openai", "openrouter", "deepseek", "qwen", "zai", "together"] as const) }),
    ...(compat.supportsEagerToolInputStreaming === undefined
      ? {}
      : { supportsEagerToolInputStreaming: Boolean(compat.supportsEagerToolInputStreaming) }),
    ...(compat.allowEmptySignature === undefined ? {} : { allowEmptySignature: Boolean(compat.allowEmptySignature) }),
    ...(compat.supportsCacheControlOnTools === undefined
      ? {}
      : { supportsCacheControlOnTools: Boolean(compat.supportsCacheControlOnTools) }),
    ...(compat.supportsTemperature === undefined ? {} : { supportsTemperature: Boolean(compat.supportsTemperature) }),
    ...(compat.supportsMessageThreads === undefined
      ? {}
      : { supportsMessageThreads: Boolean(compat.supportsMessageThreads) }),
    ...(compat.cacheControlFormat === undefined
      ? {}
      : { cacheControlFormat: enumValue(compat.cacheControlFormat, "model.compat.cacheControlFormat", ["anthropic"] as const) }),
    ...(compat.promptCacheKeyMode === undefined
      ? {}
      : { promptCacheKeyMode: enumValue(compat.promptCacheKeyMode, "model.compat.promptCacheKeyMode", ["auto", "disabled", "enabled"] as const) }),
  };
}

function isKeylessProviderKind(kind?: string): boolean {
  return kind === "ollama" || kind === "lmstudio" || kind === "vllm" || kind === "amazon-bedrock" || kind === "google-vertex";
}

const providersPolicyThrottler = new Throttler();
const providersPolicyCache = new LRUCache<string, Record<string, unknown>>({
  max: 2,
  ttl: 5_000,
});

export function registerProvidersIpc(deps: AgentHostIpcDeps): void {
  const { agentHost, ensureAgentHost } = deps;

  ipcMain.handle("agent:providers-policy", async () => {
    const cached = providersPolicyCache.get("policy");
    if (cached) return cached;
    return providersPolicyThrottler.queue(async () => {
      const again = providersPolicyCache.get("policy");
      if (again) return again;
      await ensureAgentHost();
      const policy = await agentHost.getModelGovernancePolicy();
      providersPolicyCache.set("policy", policy as unknown as Record<string, unknown>);
      return policy;
    });
  });

  ipcMain.handle("agent:providers-sync-server", async () => {
    await ensureAgentHost();
    const result = await agentHost.syncServerModelsCatalog();
    invalidateProviderCatalogCache();
    providersPolicyCache.clear();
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
    invalidateProviderCatalogCache();
    providersPolicyCache.clear();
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
    invalidateProviderCatalogCache();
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
    invalidateProviderCatalogCache();
    emitRendererEvent("app://providers-changed", { reason: "model-saved" });
    return savedModel;
  });

  ipcMain.handle("agent:providers-delete-provider", async (_e, args: unknown) => {
    await ensureAgentHost();
    const deleted = await agentHost.deleteProvider(providerId(recordValue(args, "provider delete payload").id));
    invalidateProviderCatalogCache();
    providersPolicyCache.clear();
    emitRendererEvent("app://providers-changed", { reason: "provider-deleted" });
    return deleted;
  });

  ipcMain.handle("agent:providers-delete-model", async (_e, args: unknown) => {
    await ensureAgentHost();
    const input = recordValue(args, "model delete payload");
    const deletedModel = await agentHost.deleteModel(providerId(input.providerId), modelId(input.modelId));
    invalidateProviderCatalogCache();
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
    const cleanRootBase = normalizedBase.replace(/\/(?:chat\/completions|responses|messages|models)$/u, "");

    if (providerKind === "google") {
      const ai = new GoogleGenAI({
        apiKey: apiKey ?? "",
        ...(cleanRootBase ? { httpOptions: { baseUrl: cleanRootBase } } : {}),
      });
      const pager = await ai.models.list({ config: { pageSize: 100 } });
      const models: Array<{ id: string; ownedBy?: string }> = [];
      for await (const m of pager) {
        const id = m.name?.replace(/^models\//u, "");
        if (id) models.push({ id, ownedBy: "google" });
      }
      return models;
    }

    const isAnthropic = providerKind !== undefined && ANTHROPIC_MESSAGES_KINDS.has(providerKind);
    if (isAnthropic) {
      const anthropic = new Anthropic({
        apiKey: apiKey || "none",
        baseURL: cleanRootBase.replace(/\/v1$/u, ""),
        timeout: 10_000,
        maxRetries: 0,
      });
      await anthropic.messages.countTokens({
        model: "claude-haiku-4-5",
        messages: [{ role: "user", content: "hi" }],
      });
      try {
        const page = await anthropic.models.list({ limit: 100 });
        return page.data.map((model) => ({ id: model.id, ownedBy: "anthropic" }));
      } catch {
        return [];
      }
    }

    const openai = new OpenAI({
      apiKey: apiKey || "none",
      baseURL: cleanRootBase,
      timeout: 10_000,
      maxRetries: 0,
    });
    const list = await openai.models.list();
    return list.data.map((model) => ({ id: model.id, ownedBy: model.owned_by }));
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
    const baseUrl =
      (typeof meta?.customBaseUrl === "string" && meta.customBaseUrl.trim()) ||
      (typeof storedEntry.baseUrl === "string" && storedEntry.baseUrl.trim()) ||
      (typeof preset?.baseUrl === "string" && preset.baseUrl.trim()) ||
      "";
    const apiKey = await getStoredApiKey(pid);
    const startedAt = Date.now();
    if (!baseUrl) {
      return {
        ok: false,
        providerId: pid,
        ...(targetModelId ? { modelId: targetModelId } : {}),
        ttftMs: 0,
        totalMs: Date.now() - startedAt,
        error: "No HTTP base URL configured for endpoint benchmark. Enter a Base URL under API Keys > Custom Provider and try again.",
        checkedAt: new Date().toISOString(),
      };
    }
    const normalized = baseUrl.replace(/\/$/, "");
    const normalizedBase = normalized.replace(/\/(?:chat\/completions|responses|messages|models)$/u, "");
    const endpointApi = /\/chat\/completions\/?$/u.test(normalized)
      ? "openai-completions"
      : /\/responses\/?$/u.test(normalized)
        ? "openai-responses"
        : /\/messages\/?$/u.test(normalized)
          ? "anthropic-messages"
          : undefined;
    const kind = meta?.providerKind ?? preset?.providerKind ?? pid;
    try {
      const resolvedApi =
        endpointApi ||
        (typeof storedEntry.api === "string" && storedEntry.api) ||
        (meta?.apiBackend === "messages"
          ? "anthropic-messages"
          : meta?.apiBackend === "responses"
            ? "openai-responses"
            : meta?.apiBackend === "google_genai"
              ? "google-generative-ai"
              : undefined);
      const isAnthropic =
        resolvedApi === "anthropic-messages" ||
        (!resolvedApi && ANTHROPIC_MESSAGES_KINDS.has(kind));
      const isResponses = resolvedApi === "openai-responses" || resolvedApi === "azure-openai-responses";

      if (kind === "google" || resolvedApi === "google-generative-ai") {
        const ai = new GoogleGenAI({
          apiKey: apiKey ?? "",
          ...(normalizedBase ? { httpOptions: { baseUrl: normalizedBase } } : {}),
        });
        await ai.models.list({ config: { pageSize: 1 } });
      } else if (isAnthropic) {
        const anthropic = new Anthropic({
          apiKey: apiKey || "none",
          baseURL: normalizedBase.replace(/\/v1$/u, ""),
          timeout: 10_000,
          maxRetries: 0,
        });
        if (targetModelId) {
          await anthropic.messages.create({
            model: targetModelId,
            max_tokens: 1,
            messages: [{ role: "user", content: "ping" }],
          });
        } else {
          await anthropic.messages.countTokens({
            model: "claude-haiku-4-5",
            messages: [{ role: "user", content: "ping" }],
          });
        }
      } else {
        const openai = new OpenAI({
          apiKey: apiKey || "none",
          baseURL: normalizedBase,
          timeout: 10_000,
          maxRetries: 0,
        });
        if (targetModelId && isResponses) {
          await openai.responses.create({
            model: targetModelId,
            max_output_tokens: 1,
            input: "ping",
          });
        } else if (targetModelId) {
          await openai.chat.completions.create({
            model: targetModelId,
            max_tokens: 1,
            messages: [{ role: "user", content: "ping" }],
          });
        } else {
          await openai.models.list();
        }
      }

      const elapsed = Date.now() - startedAt;
      return {
        ok: true,
        providerId: pid,
        ...(targetModelId ? { modelId: targetModelId } : {}),
        ttftMs: elapsed,
        totalMs: elapsed,
        httpStatus: 200,
        checkedAt: new Date().toISOString(),
      };
    } catch (error) {
      const status = typeof (error as { status?: unknown })?.status === "number"
        ? (error as { status: number }).status
        : undefined;
      return {
        ok: false,
        providerId: pid,
        ...(targetModelId ? { modelId: targetModelId } : {}),
        ttftMs: 0,
        totalMs: Date.now() - startedAt,
        ...(status !== undefined ? { httpStatus: status } : {}),
        error: error instanceof Error ? error.message : String(error),
        checkedAt: new Date().toISOString(),
      };
    }
  });
}

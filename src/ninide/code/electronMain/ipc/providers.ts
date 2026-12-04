/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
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
  providerId,
  recordValue,
  requiredString,
} from "./validation";
import type { AgentHostIpcDeps } from "./agentHostDeps";
import { emitRendererEvent } from "./agentHostProxy";
import { getStoredApiKey } from "../host/hostModules/modelsConfig";

const ANTHROPIC_MESSAGES_KINDS = new Set([
  "anthropic",
  "custom_anthropic",
  "minimax",
  "minimax_cn",
]);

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

export function registerProvidersIpc(deps: AgentHostIpcDeps): void {
  const { agentHost, ensureAgentHost } = deps;

  ipcMain.handle("agent:providers-policy", async () => {
    await ensureAgentHost();
    return agentHost.getModelGovernancePolicy();
  });

  ipcMain.handle("agent:providers-sync-server", async () => {
    await ensureAgentHost();
    const result = await agentHost.syncServerModelsCatalog();
    emitRendererEvent("ninide://providers-changed", { reason: "server-synced" });
    return result;
  });

  ipcMain.handle("agent:providers-save-provider", async (_e, args: unknown) => {
    const input = recordValue(args, "provider save payload");
    const provider = recordValue(input.provider, "provider");
    const normalized = {
      ...provider,
      id: providerId(provider.id),
      providerKind: requiredString(provider.providerKind, "providerKind"),
      ...(provider.label === undefined ? {} : { label: requiredString(provider.label, "label") }),
      ...(provider.apiKey === undefined ? {} : { apiKey: requiredString(provider.apiKey, "apiKey") }),
      ...(provider.baseUrl === undefined ? {} : { baseUrl: httpUrl(provider.baseUrl, "baseUrl") }),
      ...(provider.apiBackend === undefined ? {} : { apiBackend: enumValue(provider.apiBackend, "apiBackend", ["messages", "responses", "chat_completions"] as const) }),
      ...(provider.authScheme === undefined ? {} : { authScheme: enumValue(provider.authScheme, "authScheme", ["bearer", "x_api_key"] as const) }),
      ...(provider.contextWindow === undefined ? {} : { contextWindow: optionalFiniteInteger(provider.contextWindow, "contextWindow", 128000, 1, 10_000_000) }),
    };
    const result = await agentHost.saveProvider(normalized);

    emitRendererEvent("ninide://providers-changed", { reason: "provider-saved", id: normalized.id });
    return result;
  });
  ipcMain.handle("agent:providers-save-model", async (_e, args: unknown) => {
    const input = recordValue(args, "model save payload");
    const model = recordValue(input.model, "model");
    const savedModel = await agentHost.saveModel({
      ...model,
      providerId: providerId(model.providerId),
      modelId: modelId(model.modelId),
      ...(model.name === undefined ? {} : { name: requiredString(model.name, "name") }),
      ...(model.contextWindow === undefined ? {} : { contextWindow: optionalFiniteInteger(model.contextWindow, "contextWindow", 128000, 1, 10_000_000) }),
      ...(model.maxTokens === undefined ? {} : { maxTokens: optionalFiniteInteger(model.maxTokens, "maxTokens", 16384, 1, 2_000_000) }),
      ...(model.reasoning === undefined ? {} : { reasoning: Boolean(model.reasoning) }),
      ...(model.input === undefined ? {} : { input: normalizeModelInput(model.input) }),
      ...(model.cost === undefined ? {} : { cost: normalizeModelCost(model.cost) }),
      ...(model.compat === undefined ? {} : { compat: normalizeModelCompat(model.compat) }),
    });
    emitRendererEvent("ninide://providers-changed", { reason: "model-saved" });
    return savedModel;
  });
  ipcMain.handle("agent:providers-delete-provider", async (_e, args: unknown) => {
    const deleted = await agentHost.deleteProvider(providerId(recordValue(args, "provider delete payload").id));
    emitRendererEvent("ninide://providers-changed", { reason: "provider-deleted" });
    return deleted;
  });
  ipcMain.handle("agent:providers-delete-model", async (_e, args: unknown) => {
    const input = recordValue(args, "model delete payload");
    const deletedModel = await agentHost.deleteModel(providerId(input.providerId), modelId(input.modelId));
    emitRendererEvent("ninide://providers-changed", { reason: "model-deleted" });
    return deletedModel;
  });
  ipcMain.handle("agent:providers-fetch-models", async (_e, args: unknown) => {
    const input = recordValue(args, "model discovery payload");
    const baseUrl = httpUrl(input.baseUrl, "baseUrl");
    const rawProviderId = optionalString(input.providerId, "providerId");
    const directKey = optionalString(input.apiKey, "apiKey");
    const apiKey = directKey && !directKey.startsWith("•")
      ? directKey
      : (rawProviderId ? await getStoredApiKey(providerId(rawProviderId)) : undefined);
    if (!apiKey) throw new Error("apiKey must be a non-empty string");
    const providerKind = optionalString(input.providerKind, "providerKind");
    const isAnthropic = providerKind !== undefined && ANTHROPIC_MESSAGES_KINDS.has(providerKind);
    const headers: Record<string, string> = isAnthropic
      ? { "x-api-key": apiKey, "anthropic-version": "2023-06-01" }
      : { Authorization: `Bearer ${apiKey}` };
    const normalizedBase = baseUrl.replace(/\/$/, "");

    if (isAnthropic) {
      const probe = await fetch(`${normalizedBase}/v1/messages/count_tokens`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: "claude-haiku-4-5",
          messages: [{ role: "user", content: "hi" }],
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (probe.status === 404) {

        return [];
      }
      if (probe.status === 401 || probe.status === 403) {
        throw new Error(`Model catalog request failed (${probe.status})`);
      }

      return [];
    }
    const response = await fetch(`${normalizedBase}/models`, { headers });
    if (!response.ok) throw new Error(`Model catalog request failed (${response.status})`);
    const payload = await response.json() as { data?: Array<{ id: string; owned_by?: string }> };
    return (payload.data ?? []).map((model) => ({ id: model.id, ownedBy: model.owned_by }));
  });
  ipcMain.handle("agent:providers-test", async (_e, args: unknown) => {
    const input = recordValue(args, "provider test payload");
    const baseUrl = httpUrl(input.baseUrl, "baseUrl");
    const rawProviderId = optionalString(input.providerId, "providerId");
    const directKey = optionalString(input.apiKey, "apiKey");
    const apiKey = (directKey && !directKey.startsWith("•")
      ? directKey
      : (rawProviderId ? await getStoredApiKey(providerId(rawProviderId)) : undefined)) ?? "";
    const providerKind = optionalString(input.providerKind, "providerKind");
    const isAnthropic = providerKind !== undefined && ANTHROPIC_MESSAGES_KINDS.has(providerKind);
    const headers: Record<string, string> = isAnthropic
      ? { "x-api-key": apiKey, "anthropic-version": "2023-06-01" }
      : { Authorization: apiKey ? `Bearer ${apiKey}` : "Bearer " };
    const startedAt = Date.now();
    try {

      const probeUrl = isAnthropic
        ? `${baseUrl.replace(/\/$/, "")}/v1/messages`
        : `${baseUrl.replace(/\/$/, "")}/models`;
      const probeInit: RequestInit = isAnthropic
        ? {
            method: "POST",
            headers,
            body: JSON.stringify({
              model: "claude-haiku-4-5",
              max_tokens: 1,
              messages: [{ role: "user", content: "ok" }],
            }),
          }
        : { headers };
      const response = await fetch(probeUrl, { ...probeInit, signal: AbortSignal.timeout(10_000) });
      const latencyMs = Date.now() - startedAt;
      if (!response.ok) {

        if (isAnthropic && response.status === 400) {
          const body = await response.json().catch(() => ({})) as { error?: { type?: string } };
          const recoverable = body?.error?.type === "invalid_request_error";
          if (recoverable) {
            return {
              status: latencyMs > 3000 ? "degraded" : "healthy",
              latencyMs,
              httpStatus: response.status,
              probe: "messages",
              checkedAt: new Date().toISOString(),
            };
          }
        }
        return {
          status: response.status >= 500 ? "unreachable" : "degraded",
          latencyMs,
          httpStatus: response.status,
          errorCode: String(response.status),
          errorMessage: `HTTP ${response.status} ${response.statusText}`.trim(),
          checkedAt: new Date().toISOString(),
        };
      }

      if (!isAnthropic) {
        const payload = await response.json().catch(() => ({})) as { data?: unknown[] };
        const modelsCount = Array.isArray(payload.data) ? payload.data.length : undefined;
        return {
          status: latencyMs > 3000 ? "degraded" : "healthy",
          latencyMs,
          modelsCount,
          httpStatus: response.status,
          probe: "models",
          checkedAt: new Date().toISOString(),
        };
      }
      return {
        status: latencyMs > 3000 ? "degraded" : "healthy",
        latencyMs,
        httpStatus: response.status,
        probe: "messages",
        checkedAt: new Date().toISOString(),
      };
    } catch (error) {
      const latencyMs = Date.now() - startedAt;
      const err = error as NodeJS.ErrnoException;
      let errorCode: string;
      if (err.code && typeof err.code === "string") {
        errorCode = err.code;
      } else if (err.cause && typeof err.cause === "object" && "code" in err.cause && typeof (err.cause as { code: unknown }).code === "string") {
        errorCode = (err.cause as { code: string }).code;
      } else if (err.name === "AbortError") {
        errorCode = "timeout";
      } else {
        errorCode = "unknown";
      }
      const errorMessage = err.message ?? "Provider test failed";
      return {
        status: "unreachable",
        latencyMs,
        errorCode,
        errorMessage,
        checkedAt: new Date().toISOString(),
      };
    }
  });
}

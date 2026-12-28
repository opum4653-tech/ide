/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

interface CacheableBlock {
  type?: string;
  cache_control?: { type: "ephemeral" };
  [key: string]: unknown;
}

interface ProviderToolLike {
  type?: unknown;
  eager_input_streaming?: boolean;
  cache_control?: { type: "ephemeral" };
  [key: string]: unknown;
}

interface ProviderPayloadLike {
  model?: string;
  system?: string | CacheableBlock[];
  messages?: Array<{ role?: string; content?: string | CacheableBlock[] }>;
  input?: unknown;
  contents?: unknown;
  tools?: ProviderToolLike[];
  parallel_tool_calls?: boolean;
  temperature?: number;
  thinking?: { type?: string };
  [key: string]: unknown;
}

export interface ProviderRequestModelHints {
  api?: string;
  baseUrl?: string;
  compat?: Record<string, unknown>;
}

type ResolvedWireKind = "anthropic" | "openai_completions" | "openai_responses" | "other";

function resolveWireKind(p: ProviderPayloadLike, hints?: ProviderRequestModelHints): ResolvedWireKind {
  const api = typeof hints?.api === "string" ? hints.api.trim().toLowerCase() : "";
  if (api === "anthropic-messages") return "anthropic";
  if (api === "openai-responses" || api === "azure-openai-responses" || api === "openai-codex-responses") {
    return "openai_responses";
  }
  if (api === "openai-completions") return "openai_completions";
  if (api) return "other";

  if (Array.isArray(p.input)) return "openai_responses";
  if (Array.isArray(p.system)) return "anthropic";
  if (Array.isArray(p.contents)) return "other";
  if (Array.isArray(p.messages)) return "openai_completions";
  return "other";
}

/**
 * Ensures OpenAI-compatible function-calling requests explicitly advertise parallel tool calling
 * when tools are present, without mutating Anthropic or Google Gemini payloads.
 */
export function enableOpenAIParallelToolCalls(payload: unknown): unknown {
  if (!payload || typeof payload !== "object") return payload;
  const p = payload as ProviderPayloadLike;
  if (!Array.isArray(p.tools) || p.tools.length === 0) return payload;
  const hasOpenAIFunctionTools = p.tools.some(
    (t) => Boolean(t && typeof t === "object" && (t.type === "function" || t.type === "custom")),
  );
  if (!hasOpenAIFunctionTools) return payload;
  if (p.parallel_tool_calls === undefined) {
    p.parallel_tool_calls = true;
  }
  return p;
}

function stripEagerStreamingFromAnthropicTools(tools: ProviderToolLike[] | undefined): void {
  if (!Array.isArray(tools)) return;
  for (const tool of tools) {
    if (tool && typeof tool === "object" && "eager_input_streaming" in tool) {
      delete tool.eager_input_streaming;
    }
  }
}

export function applyAnthropicCacheControl(payload: unknown, hints?: ProviderRequestModelHints): unknown {
  if (!payload || typeof payload !== "object") return payload;
  const p = payload as ProviderPayloadLike;
  const wireKind = resolveWireKind(p, hints);

  if (wireKind === "openai_completions") {
    enableOpenAIParallelToolCalls(p);
    // Do not leak Anthropic-only cache_control onto generic OpenAI-compatible relays unless explicitly configured.
    if (hints?.compat?.cacheControlFormat !== "anthropic" && Array.isArray(p.messages)) {
      for (const msg of p.messages) {
        if (!Array.isArray(msg?.content)) continue;
        for (const block of msg.content) {
          if (block && typeof block === "object" && "cache_control" in block) {
            delete block.cache_control;
          }
        }
      }
    }
    return p;
  }

  if (wireKind === "openai_responses") {
    if (Array.isArray(p.tools) && p.tools.length > 0 && p.parallel_tool_calls === undefined) {
      p.parallel_tool_calls = true;
    }
    return p;
  }

  if (wireKind !== "anthropic") {
    return p;
  }

  // OpenHands-parity drop_params: Anthropic rejects `temperature` alongside active extended/adaptive thinking.
  const thinkingType = p.thinking && typeof p.thinking === "object" ? p.thinking.type : undefined;
  if ((thinkingType === "enabled" || thinkingType === "adaptive") && p.temperature !== undefined) {
    delete p.temperature;
  }

  if (hints?.compat?.supportsEagerToolInputStreaming === false) {
    stripEagerStreamingFromAnthropicTools(p.tools);
  }

  if (typeof p.system === "string" && p.system.trim()) {
    p.system = [
      {
        type: "text",
        text: p.system,
        cache_control: { type: "ephemeral" },
      },
    ];
  } else if (Array.isArray(p.system) && p.system.length > 0) {
    const lastIdx = p.system.length - 1;
    const last = p.system[lastIdx];
    if (last && typeof last === "object" && !last.cache_control) {
      p.system[lastIdx] = { ...last, cache_control: { type: "ephemeral" } };
    }
  }

  if (hints?.compat?.supportsCacheControlOnTools !== false && Array.isArray(p.tools) && p.tools.length > 0) {
    const lastTool = p.tools[p.tools.length - 1];
    if (lastTool && typeof lastTool === "object" && !lastTool.cache_control) {
      lastTool.cache_control = { type: "ephemeral" };
    }
  }

  if (Array.isArray(p.messages) && p.messages.length >= 2) {
    const targetMsg = p.messages[p.messages.length - 2];
    if (targetMsg && Array.isArray(targetMsg.content) && targetMsg.content.length > 0) {
      const idx = targetMsg.content.length - 1;
      const block = targetMsg.content[idx];
      if (block && typeof block === "object" && !block.cache_control) {
        targetMsg.content[idx] = { ...block, cache_control: { type: "ephemeral" } };
      }
    }
  }

  return p;
}

export function registerPromptCacheControl(ninsorAgent: ExtensionAPI): void {
  ninsorAgent.on("before_provider_request", (event, ctx) => {
    const raw = (event as { payload?: unknown }).payload;
    if (!raw) return undefined;
    const model = ctx?.model as { api?: unknown; baseUrl?: unknown; compat?: unknown } | undefined;
    return applyAnthropicCacheControl(raw, {
      api: typeof model?.api === "string" ? model.api : undefined,
      baseUrl: typeof model?.baseUrl === "string" ? model.baseUrl : undefined,
      compat:
        model?.compat && typeof model.compat === "object" && !Array.isArray(model.compat)
          ? (model.compat as Record<string, unknown>)
          : undefined,
    });
  });
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

interface CacheableBlock {
  type?: string;
  cache_control?: { type: "ephemeral" };
  [key: string]: unknown;
}

interface ProviderPayloadLike {
  model?: string;
  system?: string | CacheableBlock[];
  messages?: Array<{ role?: string; content?: string | CacheableBlock[] }>;
  tools?: Array<{ type?: unknown }>;
  parallel_tool_calls?: boolean;
  [key: string]: unknown;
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

export function applyAnthropicCacheControl(payload: unknown): unknown {
  if (!payload || typeof payload !== "object") return payload;
  const p = payload as ProviderPayloadLike;
  const looksAnthropic =
    Array.isArray(p.system) ||
    (typeof p.model === "string" && p.model.toLowerCase().includes("claude"));
  if (!looksAnthropic) return enableOpenAIParallelToolCalls(payload);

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

export function registerPromptCacheControl(pi: ExtensionAPI): void {
  pi.on("before_provider_request", (event) => {
    const raw = (event as { payload?: unknown }).payload;
    if (!raw) return undefined;
    return applyAnthropicCacheControl(raw);
  });
}

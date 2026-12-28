/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Ported & adapted from VS Code Copilot Chat (`platform/thinking/common/thinking.ts` &
 * `thinkingUtils.ts`): unified cross-provider reasoning extraction and mode-aware budget hints.
 */

export interface RawReasoningPayload {
  cot_id?: string;
  cot_summary?: string;
  reasoning_opaque?: string;
  reasoning_text?: string;
  reasoning_content?: string;
  thinking?: string;
  signature?: string;
}

export interface NormalizedThinkingBlock {
  id?: string;
  text?: string;
  encrypted?: string;
}

export function extractThinkingBlock(payload: RawReasoningPayload | undefined): NormalizedThinkingBlock | undefined {
  if (!payload) return undefined;

  const text =
    payload.cot_summary ??
    payload.reasoning_text ??
    payload.reasoning_content ??
    payload.thinking;

  const id = payload.cot_id ?? payload.reasoning_opaque ?? payload.signature;

  if (payload.reasoning_opaque) {
    return {
      id: payload.reasoning_opaque,
      ...(text ? { text } : {}),
      encrypted: payload.reasoning_opaque,
    };
  }
  if (id && text) return { id, text };
  if (text) return { text };
  if (id) return { id };
  return undefined;
}

export { recommendedReasoningDirective } from "@app/agent";

export function detectReasoningProviderFamily(providerOrModel: string | undefined): string {
  const lower = (providerOrModel ?? "").toLowerCase();
  if (!lower) return "generic";
  if (lower.includes("anthropic") || lower.includes("claude")) return "anthropic";
  if (lower.includes("deepseek")) return "deepseek";
  if (lower.includes("google") || lower.includes("gemini")) return "google";
  if (lower.includes("openai") || lower.includes("gpt") || lower.includes("o1") || lower.includes("o3") || lower.includes("o4")) {
    return "openai";
  }
  return lower.split("/")[0] || "generic";
}

/**
 * Strips provider-bound thinking signatures (`thinking`, `redacted_thinking`, `reasoningOpaque`)
 * when replaying conversation history into a different provider family during mid-turn failover
 * so the target provider never rejects the payload with HTTP 400 signature mismatch.
 */
export function sanitizeCrossProviderThinking<T extends { role?: unknown; provider?: unknown; content?: unknown }>(
  messages: readonly T[],
  targetProvider: string | undefined,
): { messages: T[]; sanitizedCount: number } {
  const targetFamily = detectReasoningProviderFamily(targetProvider);
  if (targetFamily === "generic") {
    return { messages: [...messages], sanitizedCount: 0 };
  }

  let sanitizedCount = 0;
  const patched = messages.map((msg) => {
    if (!msg || typeof msg !== "object" || msg.role !== "assistant") return msg;
    const msgFamily = detectReasoningProviderFamily(
      typeof msg.provider === "string" ? msg.provider : undefined,
    );
    if (msgFamily === "generic" || msgFamily === targetFamily) return msg;
    if (!Array.isArray(msg.content)) return msg;

    let changed = false;
    const nextContent = msg.content.filter((part) => {
      if (!part || typeof part !== "object") return true;
      const p = part as { type?: unknown; thinkingSignature?: unknown; reasoningOpaque?: unknown };
      if (p.type === "thinking" || p.type === "redacted_thinking" || p.thinkingSignature || p.reasoningOpaque) {
        changed = true;
        sanitizedCount += 1;
        return false;
      }
      return true;
    });

    if (!changed) return msg;
    return { ...msg, content: nextContent };
  });

  return {
    messages: sanitizedCount > 0 ? patched : [...messages],
    sanitizedCount,
  };
}

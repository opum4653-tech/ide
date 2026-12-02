/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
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

export function recommendedReasoningDirective(mode: "agent" | "plan" | "debug" | "ask", modelSupportsReasoning?: boolean): string {
  if (mode === "plan") {
    return "Allocate deep structured reasoning before finalizing architecture choices, failure modes, and dependencies.";
  }
  if (mode === "debug") {
    return "Use hypothesis-driven causal reasoning: isolate exact failure state from logs/traces before modifying code.";
  }
  if (mode === "ask") {
    return "Keep reasoning crisp and answer strictly from observed workspace evidence.";
  }
  return modelSupportsReasoning
    ? "Reason concisely over callers, edge cases, and verification steps; avoid echoing internal deliberation in visible prose."
    : "Plan edits step by step cleanly and verify every modified file after applying changes.";
}

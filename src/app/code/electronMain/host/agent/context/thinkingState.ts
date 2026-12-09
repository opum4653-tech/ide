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

export function recommendedReasoningDirective(
  mode: "agent" | "plan" | "debug" | "ask",
  modelSupportsReasoning?: boolean,
  thinkingLevel?: "off" | "minimal" | "low" | "medium" | "high" | "xhigh",
): string {
  const tierHint = (() => {
    switch (thinkingLevel) {
      case "off":
        return "Reasoning effort is OFF: minimize internal deliberation, execute straightforward read/edit steps directly, and keep responses crisp.";
      case "minimal":
      case "low":
        return "Reasoning effort is LOW: quickly verify primary callers/files and execute cleanly without over-deliberating.";
      case "high":
      case "xhigh":
        return "Reasoning effort is HIGH: perform deep adversarial analysis before acting — audit cross-file callers/callees, race conditions, ABI/OS invariants, failure modes, and verify empirically after every change.";
      case "medium":
      default:
        return "Reason systematically over callers, edge cases, and verification steps before modifying code; avoid echoing internal deliberation in visible prose.";
    }
  })();

  if (mode === "plan") {
    return `${tierHint} Allocate structured architectural analysis before finalizing choices, failure modes, and dependencies.`;
  }
  if (mode === "debug") {
    return `${tierHint} Use hypothesis-driven causal reasoning: isolate exact failure state from logs/traces before modifying code.`;
  }
  if (mode === "ask") {
    return `${tierHint} Answer strictly from observed workspace evidence.`;
  }
  return modelSupportsReasoning === false
    ? `${tierHint} For non-reasoning backends, structure analysis cleanly via targeted parallel tool reads before applying edits.`
    : tierHint;
}

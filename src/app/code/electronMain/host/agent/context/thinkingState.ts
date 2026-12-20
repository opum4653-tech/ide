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

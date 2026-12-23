/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from ByteDance DeerFlow (`deerflow/agents/middlewares/tool_output_budget_middleware.py`):
 *  Copyright (c) 2025 ByteDance Ltd. and/or its affiliates — MIT License.
 *--------------------------------------------------------------------------------------------*/

import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { BrainProcessor, ProcessInputStepArgs } from "./processorTypes";

export const DEFAULT_PER_TOOL_CHAR_CAP = 24_000;
export const DEFAULT_TURN_TOOL_CHAR_BUDGET = 80_000;

export function buildBoundedOutputSynopsis(text: string, maxChars = DEFAULT_PER_TOOL_CHAR_CAP): string {
  if (text.length <= maxChars) return text;
  const headChars = Math.floor(maxChars * 0.65);
  const tailChars = Math.max(256, maxChars - headChars - 120);
  const omitted = text.length - headChars - tailChars;
  return `${text.slice(0, headChars)}\n\n... [Output synopsis: ${omitted} chars omitted of ${text.length} total] ...\n\n${text.slice(text.length - tailChars)}`;
}

export function applyToolOutputBudget(
  messages: readonly AgentMessage[],
  options: { perToolCap?: number; turnBudget?: number } = {},
): { messages: AgentMessage[]; truncatedCount: number } {
  const perToolCap = options.perToolCap ?? DEFAULT_PER_TOOL_CHAR_CAP;
  const turnBudget = options.turnBudget ?? DEFAULT_TURN_TOOL_CHAR_BUDGET;
  let remaining = turnBudget;
  let truncatedCount = 0;

  // Walk newest-to-oldest so most recent tool outputs get priority budget
  const out = [...messages];
  for (let i = out.length - 1; i >= 0; i--) {
    const msg = out[i] as { role?: unknown; content?: unknown } | undefined;
    if (!msg || (msg.role !== "toolResult" && msg.role !== "tool")) continue;
    if (!Array.isArray(msg.content)) continue;

    let changed = false;
    const nextParts = msg.content.map((part) => {
      if (!part || typeof part !== "object") return part;
      const p = part as { type?: unknown; text?: unknown };
      if (p.type !== "text" || typeof p.text !== "string") return part;
      const allowed = Math.max(512, Math.min(perToolCap, remaining));
      if (p.text.length > allowed) {
        changed = true;
        truncatedCount += 1;
        const bounded = buildBoundedOutputSynopsis(p.text, allowed);
        remaining = Math.max(0, remaining - bounded.length);
        return { ...p, text: bounded };
      }
      remaining = Math.max(0, remaining - p.text.length);
      return part;
    });

    if (changed) {
      out[i] = { ...(msg as object), content: nextParts } as AgentMessage;
    }
  }

  return { messages: out, truncatedCount };
}

export function createToolOutputBudgetProcessor(options?: {
  perToolCap?: number;
  turnBudget?: number;
}): BrainProcessor {
  return {
    id: "brain-tool-output-budget",
    name: "Tool Output Budget & Synopsis",
    processInputStep(args: ProcessInputStepArgs) {
      const res = applyToolOutputBudget(args.messages, options);
      return res.truncatedCount > 0 ? { messages: res.messages } : undefined;
    },
  };
}

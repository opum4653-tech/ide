/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from ByteDance DeerFlow (`deerflow/agents/middlewares/tool_output_budget_middleware.py`):
 *  Copyright (c) 2025 ByteDance Ltd. and/or its affiliates — MIT License.
 *--------------------------------------------------------------------------------------------*/

import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { BrainProcessor, ProcessInputStepArgs } from "./processorTypes";

export const DEFAULT_PER_TOOL_CHAR_CAP = 16_000;
export const DEFAULT_TURN_TOOL_CHAR_BUDGET = 48_000;
export const SETTLED_OBSERVATION_MASK_THRESHOLD_CHARS = 18_000;
export const SETTLED_OBSERVATION_KEEP_MIN_CHARS = 1_200;

const SAVED_OUTPUT_PATH_RE = /full output saved to ([^\s—\]]+)/i;

export function buildBoundedOutputSynopsis(text: string, maxChars = DEFAULT_PER_TOOL_CHAR_CAP): string {
  if (text.length <= maxChars) return text;
  const headChars = Math.floor(maxChars * 0.65);
  const tailChars = Math.max(256, maxChars - headChars - 120);
  const omitted = text.length - headChars - tailChars;
  return `${text.slice(0, headChars)}\n\n... [Output synopsis: ${omitted} chars omitted of ${text.length} total] ...\n\n${text.slice(text.length - tailChars)}`;
}

function buildMaskedSettledObservation(text: string, toolName: string): string {
  const pathMatch = SAVED_OUTPUT_PATH_RE.exec(text);
  const savedPath = pathMatch?.[1];
  const head = text.slice(0, 260).replace(/\s+/g, " ").trim();
  const pointer = savedPath
    ? `full output saved at ${savedPath} — inspect with read/grep if needed`
    : "archived in session history — use historySearch/historyRead if needed";
  return `[Prior ${toolName} observation masked (${text.length} chars; ${pointer})]\nPreview: ${head}...`;
}

/**
 * Deduplicates stacked `app-turn-context` volatile delta messages across multi-turn
 * histories, keeping strictly the latest active turn-context message at the tail.
 */
export function foldStaleTurnContextMessages(messages: readonly AgentMessage[]): {
  messages: AgentMessage[];
  removedCount: number;
} {
  let latestTurnContextIdx = -1;
  let totalTurnContextCount = 0;

  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i] as { customType?: unknown } | undefined;
    if (msg?.customType === "app-turn-context") {
      latestTurnContextIdx = i;
      totalTurnContextCount += 1;
    }
  }

  if (totalTurnContextCount <= 1) {
    return { messages: [...messages], removedCount: 0 };
  }

  const out: AgentMessage[] = [];
  let removedCount = 0;
  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i] as { customType?: unknown } | undefined;
    if (msg?.customType === "app-turn-context" && i !== latestTurnContextIdx) {
      removedCount += 1;
      continue;
    }
    out.push(messages[i]!);
  }
  return { messages: out, removedCount };
}

function findRecentTurnBoundary(messages: readonly AgentMessage[], keepRecentUserTurns = 2): number {
  let seenUserTurns = 0;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i] as { role?: unknown; customType?: unknown } | undefined;
    if (msg?.role === "user" && msg.customType !== "app-turn-context") {
      seenUserTurns += 1;
      if (seenUserTurns >= keepRecentUserTurns) {
        return i;
      }
    }
  }
  return 0;
}

function estimateTotalTextChars(messages: readonly AgentMessage[]): number {
  let total = 0;
  for (const raw of messages) {
    const msg = raw as { content?: unknown } | undefined;
    if (!msg) continue;
    if (typeof msg.content === "string") {
      total += msg.content.length;
    } else if (Array.isArray(msg.content)) {
      for (const part of msg.content) {
        if (part && typeof part === "object") {
          const text = (part as { text?: unknown }).text;
          if (typeof text === "string") total += text.length;
        }
      }
    }
  }
  return total;
}

export function applyToolOutputBudget(
  messages: readonly AgentMessage[],
  options: {
    perToolCap?: number;
    turnBudget?: number;
    maskThresholdChars?: number;
    keepRecentUserTurns?: number;
  } = {},
): { messages: AgentMessage[]; truncatedCount: number; foldedTurnContexts: number; maskedCount: number } {
  const folded = foldStaleTurnContextMessages(messages);
  const perToolCap = options.perToolCap ?? DEFAULT_PER_TOOL_CHAR_CAP;
  const turnBudget = options.turnBudget ?? DEFAULT_TURN_TOOL_CHAR_BUDGET;
  const maskThreshold = options.maskThresholdChars ?? SETTLED_OBSERVATION_MASK_THRESHOLD_CHARS;
  const keepRecentUserTurns = options.keepRecentUserTurns ?? 2;

  const out = [...folded.messages];
  const recentCutoff = findRecentTurnBoundary(out, keepRecentUserTurns);
  const shouldMaskSettled = recentCutoff > 0 && estimateTotalTextChars(out) > maskThreshold;

  let remaining = turnBudget;
  let truncatedCount = 0;
  let maskedCount = 0;

  // Walk newest-to-oldest so most recent tool outputs get priority budget
  for (let i = out.length - 1; i >= 0; i -= 1) {
    const msg = out[i] as { role?: unknown; toolName?: unknown; content?: unknown } | undefined;
    if (!msg || (msg.role !== "toolResult" && msg.role !== "tool")) continue;
    if (!Array.isArray(msg.content)) continue;

    const toolName = typeof msg.toolName === "string" && msg.toolName ? msg.toolName : "tool";
    const isSettledOlderTurn = shouldMaskSettled && i < recentCutoff;

    let changed = false;
    const nextParts = msg.content.map((part) => {
      if (!part || typeof part !== "object") return part;
      const p = part as { type?: unknown; text?: unknown };
      if (p.type !== "text" || typeof p.text !== "string") return part;

      if (isSettledOlderTurn && p.text.length > SETTLED_OBSERVATION_KEEP_MIN_CHARS) {
        changed = true;
        maskedCount += 1;
        const masked = buildMaskedSettledObservation(p.text, toolName);
        remaining = Math.max(0, remaining - masked.length);
        return { ...p, text: masked };
      }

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

  return {
    messages: out,
    truncatedCount,
    foldedTurnContexts: folded.removedCount,
    maskedCount,
  };
}

export function createToolOutputBudgetProcessor(options?: {
  perToolCap?: number;
  turnBudget?: number;
  maskThresholdChars?: number;
  keepRecentUserTurns?: number;
}): BrainProcessor {
  return {
    id: "brain-tool-output-budget",
    name: "Tool Output Budget, Observation Masking & Turn Context Folding",
    processInputStep(args: ProcessInputStepArgs) {
      const res = applyToolOutputBudget(args.messages, options);
      return res.truncatedCount > 0 || res.foldedTurnContexts > 0 || res.maskedCount > 0
        ? { messages: res.messages }
        : undefined;
    },
  };
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { countTokens } from "@ninide/base";
import type { ChatMessage } from "@ninide/ui-state/session-store";

export function estimateTextTokens(text: string): number {
  return countTokens(text);
}

export function estimateMessageTokens(message: ChatMessage): number {
  let total = 0;
  for (const p of message.parts) {
    if (p.kind === "text") {
      total += estimateTextTokens(p.text);
    } else if (p.kind === "thought") {
      total += estimateTextTokens(p.text);
    } else if (p.kind === "tool_call") {
      total += estimateToolCallTokens(p.toolCall);
    }
  }
  return total;
}

export function estimateToolCallTokens(tc: {
  title: string;
  content?: Array<
    | { type: "text"; text: string }
    | { type: "command_output"; command?: string; output: string }
    | { type: "diff"; diff: { path: string; old: string; new: string } }
  >;
  rawInput?: unknown;
}): number {
  let total = estimateTextTokens(tc.title);
  for (const c of tc.content ?? []) {
    if (c.type === "command_output") {
      if (c.command) total += estimateTextTokens(c.command);
      total += estimateTextTokens(c.output);
    } else if (c.type === "text") {
      total += estimateTextTokens(c.text);
    } else if (c.type === "diff") {
      total += estimateTextTokens(c.diff.path);
      total += estimateTextTokens(c.diff.old);
      total += estimateTextTokens(c.diff.new);
    }
  }
  if (tc.rawInput != null) {
    const raw = typeof tc.rawInput === "string" ? tc.rawInput : JSON.stringify(tc.rawInput);
    total += estimateTextTokens(raw);
  }
  return total;
}

export function estimateConversationTokens(messages: ChatMessage[]): number {
  return messages.reduce((s, m) => s + estimateMessageTokens(m), 0);
}

import { localize } from "@ninide/nls";

export interface CostEstimate {
   
  newTokens: number;
   
  projectedTotal: number;
   
  projectedPct: number;
   
  label: string;
   
  severity: "ok" | "warn" | "danger";
}

export function estimateSendCost(
  text: string,
  ctxUsed?: number,
  ctxTotal?: number,
): CostEstimate {
  const newTokens = estimateTextTokens(text);
  const projectedTotal = (ctxUsed ?? 0) + newTokens;
  const projectedPct = ctxTotal && ctxTotal > 0
    ? Math.round((projectedTotal / ctxTotal) * 100)
    : 0;
  const severity: CostEstimate["severity"] =
    projectedPct > 85 ? "danger" : projectedPct > 60 ? "warn" : "ok";
  const label = `+${newTokens}${projectedPct > 0 ? ` · ${localize("tokenEstimate.estPct", "est. {0}%", projectedPct)}` : ""}`;
  return { newTokens, projectedTotal, projectedPct, label, severity };
}

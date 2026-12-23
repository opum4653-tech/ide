/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/memory/src/processors/observational-memory/observer-agent.ts` and `reflector-agent.ts`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { estimateTokens } from "@earendil-works/pi-coding-agent";
import { countTokens } from "@app/base";

export const OBSERVER_SYSTEM_PROMPT = `You are the observational memory extractor for a software engineering AI agent.
Your observations will be the ONLY durable long-term memory of older conversation turns once raw messages roll out of the context window.

Rules:
- Distinguish authoritative USER ASSERTIONS ("User stated: ...") from QUESTIONS ("User asked: ...").
- Preserve exact file paths (including inspected/explored files so already-completed exploration is NOT repeated), symbol names, architectural discoveries, design decisions, task state, command outputs, exit codes, error strings, and dates/times.
- Mark completed verified work with a checkmark bullet and state the concrete verified outcome.
- Group repetitive read/search actions into concise parent bullets listing inspected file paths and key findings.
- When user requirements or decisions change, explicitly note the new state supersedes the previous one.
- Output inside <observations>...</observations> XML tags using short factual bullet lines prefixed with (HH:MM).`;

export const REFLECTOR_SYSTEM_PROMPT = `You are the observational memory reflector.
Condense and reorganize accumulated observations into a tighter, coherent, lossless memory snapshot while preserving:
- Every concrete explored/edited file path, API/symbol name, version, key discovery, architectural decision, user preference, task state, and verified completed work.
- Chronological clarity (superseded decisions clearly marked as replaced).
- Authoritative user assertions over questions.
- Active unresolved bugs or next steps so no completed exploration is repeated.
Output the consolidated observations inside <observations>...</observations> XML tags.`;

export interface ParsedObserverOutput {
  observations: string;
  currentTask?: string;
}

export function extractAgentMessageText(message: AgentMessage): string {
  const m = message as { role?: unknown; content?: unknown; toolName?: unknown };
  if (typeof m.content === "string") return m.content;
  if (!Array.isArray(m.content)) return "";
  const chunks: string[] = [];
  for (const part of m.content) {
    if (!part || typeof part !== "object") continue;
    const p = part as { type?: unknown; text?: unknown; name?: unknown; arguments?: unknown };
    if (p.type === "text" && typeof p.text === "string") {
      chunks.push(p.text);
    } else if (p.type === "toolCall" && typeof p.name === "string") {
      chunks.push(`[toolCall ${p.name}(${JSON.stringify(p.arguments ?? {}).slice(0, 300)})]`);
    }
  }
  return chunks.join("\n");
}

export function getAgentMessageTimestamp(message: AgentMessage, fallbackMs: number): number {
  const ts = (message as { timestamp?: unknown }).timestamp;
  return typeof ts === "number" && Number.isFinite(ts) && ts > 0 ? ts : fallbackMs;
}

export function estimateAgentMessageTokens(message: AgentMessage): number {
  const sdkEstimate = estimateTokens(message as Parameters<typeof estimateTokens>[0]);
  if (sdkEstimate > 0) return Math.max(4, sdkEstimate);
  const text = extractAgentMessageText(message);
  return Math.max(4, countTokens(text));
}

export function estimateTextTokens(text: string): number {
  return text ? countTokens(text) : 0;
}

export function formatMessagesForObserver(messages: readonly AgentMessage[]): string {
  return messages
    .map((msg, idx) => {
      const role = String((msg as { role?: unknown }).role ?? "unknown");
      const ts = getAgentMessageTimestamp(msg, Date.now() + idx);
      const time = new Date(ts).toISOString();
      const body = extractAgentMessageText(msg).slice(0, 4000);
      return `[${time}] ${role.toUpperCase()}: ${body}`;
    })
    .join("\n\n");
}

export function parseObserverOutput(raw: string): ParsedObserverOutput {
  const obsMatch = raw.match(/<observations>([\s\S]*?)<\/observations>/i);
  const taskMatch = raw.match(/<current-task>([\s\S]*?)<\/current-task>/i);
  const observations = obsMatch?.[1]
    ? obsMatch[1].trim()
    : raw
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter((line) => /^[-*•🔴🟡🟢✅]/u.test(line))
        .join("\n");

  return {
    observations,
    ...(taskMatch?.[1]?.trim() ? { currentTask: taskMatch[1].trim() } : {}),
  };
}

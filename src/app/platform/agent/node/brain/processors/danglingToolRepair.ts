/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from ByteDance DeerFlow (`deerflow/agents/middlewares/dangling_tool_call_middleware.py`):
 *  Copyright (c) 2025 ByteDance Ltd. and/or its affiliates — MIT License.
 *--------------------------------------------------------------------------------------------*/

import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { jsonrepair } from "jsonrepair";
import { sanitizeCrossProviderThinking } from "../../context/thinkingState";
import type { BrainProcessor, ProcessInputStepArgs } from "./processorTypes";

interface ToolCallRef {
  id: string;
  name: string;
}

function extractToolCalls(msg: unknown): ToolCallRef[] {
  if (!msg || typeof msg !== "object") return [];
  const obj = msg as { role?: unknown; toolCalls?: unknown; content?: unknown };
  if (obj.role !== "assistant") return [];

  const refs: ToolCallRef[] = [];
  if (Array.isArray(obj.toolCalls)) {
    for (const call of obj.toolCalls) {
      if (call && typeof call === "object") {
        const c = call as { id?: unknown; name?: unknown };
        if (typeof c.id === "string" && c.id) {
          refs.push({ id: c.id, name: typeof c.name === "string" ? c.name : "unknown_tool" });
        }
      }
    }
  }
  if (Array.isArray(obj.content)) {
    for (const part of obj.content) {
      if (part && typeof part === "object") {
        const p = part as { type?: unknown; id?: unknown; name?: unknown };
        if ((p.type === "toolCall" || p.type === "tool_use") && typeof p.id === "string" && p.id) {
          refs.push({ id: p.id, name: typeof p.name === "string" ? p.name : "unknown_tool" });
        }
      }
    }
  }
  return refs;
}

function extractInlineToolResultIds(msg: unknown): string[] {
  if (!msg || typeof msg !== "object") return [];
  const obj = msg as { role?: unknown; content?: unknown };
  if (!Array.isArray(obj.content)) return [];
  const ids: string[] = [];
  for (const part of obj.content) {
    if (part && typeof part === "object") {
      const p = part as { type?: unknown; toolCallId?: unknown; tool_use_id?: unknown };
      if (p.type === "toolResult" || p.type === "tool_result") {
        if (typeof p.toolCallId === "string" && p.toolCallId) ids.push(p.toolCallId);
        if (typeof p.tool_use_id === "string" && p.tool_use_id) ids.push(p.tool_use_id);
      }
    }
  }
  return ids;
}

function getStandaloneToolResultId(msg: unknown): string | undefined {
  if (!msg || typeof msg !== "object") return undefined;
  const obj = msg as { role?: unknown; toolCallId?: unknown; tool_call_id?: unknown };
  if (obj.role !== "toolResult" && obj.role !== "tool") return undefined;
  if (typeof obj.toolCallId === "string" && obj.toolCallId) return obj.toolCallId;
  if (typeof obj.tool_call_id === "string" && obj.tool_call_id) return obj.tool_call_id;
  return "";
}

/**
 * Enforces strict OpenAI / DeepSeek / Anthropic tool-call adjacency:
 * 1. Every `assistant` tool call must be matched immediately by a `toolResult` before any non-tool turn.
 * 2. Orphaned or duplicate standalone `toolResult`/`tool` messages without an active preceding tool call
 *    are stripped so providers never reject the request with 400 malformed conversation history.
 */
export function repairDanglingToolCalls(messages: readonly AgentMessage[]): {
  messages: AgentMessage[];
  repairedCount: number;
} {
  const patched: AgentMessage[] = [];
  let pendingCalls: ToolCallRef[] = [];
  let repairedCount = 0;

  const flushPendingAsInterrupted = () => {
    if (pendingCalls.length === 0) return;
    for (const call of pendingCalls) {
      repairedCount += 1;
      patched.push({
        role: "toolResult",
        toolCallId: call.id,
        toolName: call.name,
        content: [{ type: "text", text: "[Tool call interrupted before completion; recovered cleanly.]" }],
        isError: true,
        timestamp: Date.now(),
      } as unknown as AgentMessage);
    }
    pendingCalls = [];
  };

  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i]!;
    const standaloneResultId = getStandaloneToolResultId(msg);

    if (standaloneResultId !== undefined) {
      const idx = standaloneResultId ? pendingCalls.findIndex((c) => c.id === standaloneResultId) : -1;
      if (idx === -1) {
        // Orphaned or duplicate toolResult without a preceding unresolved assistant toolCall.
        repairedCount += 1;
        continue;
      }
      pendingCalls.splice(idx, 1);
      patched.push(msg);
      continue;
    }

    const inlineIds = extractInlineToolResultIds(msg);
    if (inlineIds.length > 0 && pendingCalls.length > 0) {
      const matchedInline = new Set(inlineIds);
      pendingCalls = pendingCalls.filter((c) => !matchedInline.has(c.id));
      patched.push(msg);
      continue;
    }

    // Any non-tool-result message closes the previous assistant tool-call window.
    flushPendingAsInterrupted();
    patched.push(msg);

    const calls = extractToolCalls(msg);
    if (calls.length > 0) {
      pendingCalls = [...calls];
    }
  }

  flushPendingAsInterrupted();
  return { messages: repairedCount > 0 ? patched : [...messages], repairedCount };
}

function repairStringifiedToolCallArgs<T extends AgentMessage>(
  messages: readonly T[],
): { messages: T[]; repairedArgsCount: number } {
  let repairedArgsCount = 0;
  const out = messages.map((msg) => {
    if (!msg || typeof msg !== "object" || (msg as { role?: unknown }).role !== "assistant") {
      return msg;
    }
    const obj = msg as { content?: unknown };
    if (!Array.isArray(obj.content)) return msg;
    let changed = false;
    const nextContent = obj.content.map((part) => {
      if (!part || typeof part !== "object") return part;
      const p = part as { type?: unknown; arguments?: unknown };
      if ((p.type === "toolCall" || p.type === "tool_use") && typeof p.arguments === "string") {
        try {
          const parsed = JSON.parse(jsonrepair(p.arguments));
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            changed = true;
            repairedArgsCount += 1;
            return { ...p, arguments: parsed };
          }
        } catch {
          // Leave untouched if unparseable object
        }
      }
      return part;
    });
    return changed ? ({ ...obj, content: nextContent } as T) : msg;
  });
  return { messages: repairedArgsCount > 0 ? out : [...messages], repairedArgsCount };
}

export function createDanglingToolRepairProcessor(): BrainProcessor {
  return {
    id: "brain-dangling-tool-repair",
    name: "Dangling Tool Call & Replay Repair",
    processInputStep(args: ProcessInputStepArgs) {
      const dangling = repairDanglingToolCalls(args.messages);
      const argsRepaired = repairStringifiedToolCallArgs(dangling.messages);
      const targetProvider =
        typeof args.state?.activeProviderId === "string"
          ? args.state.activeProviderId
          : typeof args.state?.failoverTargetProvider === "string"
            ? args.state.failoverTargetProvider
            : undefined;
      const thinkingSanitized = sanitizeCrossProviderThinking(argsRepaired.messages, targetProvider);
      const changed =
        dangling.repairedCount > 0 ||
        argsRepaired.repairedArgsCount > 0 ||
        thinkingSanitized.sanitizedCount > 0;
      return changed ? { messages: thinkingSanitized.messages } : undefined;
    },
  };
}

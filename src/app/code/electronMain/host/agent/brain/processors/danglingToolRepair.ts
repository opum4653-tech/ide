/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from ByteDance DeerFlow (`deerflow/agents/middlewares/dangling_tool_call_middleware.py`):
 *  Copyright (c) 2025 ByteDance Ltd. and/or its affiliates — MIT License.
 *--------------------------------------------------------------------------------------------*/

import type { AgentMessage } from "@earendil-works/pi-agent-core";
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

function extractResolvedToolCallIds(messages: readonly AgentMessage[]): Set<string> {
  const resolved = new Set<string>();
  for (const msg of messages) {
    if (!msg || typeof msg !== "object") continue;
    const obj = msg as { role?: unknown; toolCallId?: unknown; tool_call_id?: unknown; content?: unknown };
    if (obj.role === "toolResult" || obj.role === "tool") {
      if (typeof obj.toolCallId === "string" && obj.toolCallId) resolved.add(obj.toolCallId);
      if (typeof obj.tool_call_id === "string" && obj.tool_call_id) resolved.add(obj.tool_call_id);
    }
    if (Array.isArray(obj.content)) {
      for (const part of obj.content) {
        if (part && typeof part === "object") {
          const p = part as { type?: unknown; toolCallId?: unknown; tool_use_id?: unknown };
          if ((p.type === "toolResult" || p.type === "tool_result")) {
            if (typeof p.toolCallId === "string" && p.toolCallId) resolved.add(p.toolCallId);
            if (typeof p.tool_use_id === "string" && p.tool_use_id) resolved.add(p.tool_use_id);
          }
        }
      }
    }
  }
  return resolved;
}

export function repairDanglingToolCalls(messages: readonly AgentMessage[]): {
  messages: AgentMessage[];
  repairedCount: number;
} {
  const resolved = extractResolvedToolCallIds(messages);
  const patched: AgentMessage[] = [];
  let repairedCount = 0;

  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i]!;
    patched.push(msg);

    const calls = extractToolCalls(msg);
    if (calls.length === 0) continue;

    // Only repair calls that lack a matching toolResult anywhere later in history
    for (const call of calls) {
      if (resolved.has(call.id)) continue;
      resolved.add(call.id);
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
  }

  return { messages: repairedCount > 0 ? patched : [...messages], repairedCount };
}

export function createDanglingToolRepairProcessor(): BrainProcessor {
  return {
    id: "brain-dangling-tool-repair",
    name: "Dangling Tool Call Repair",
    processInputStep(args: ProcessInputStepArgs) {
      const res = repairDanglingToolCalls(args.messages);
      return res.repairedCount > 0 ? { messages: res.messages } : undefined;
    },
  };
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type {
  AgentMessageChunk,
  AgentThoughtChunk,
  ToolCallContent,
  ToolCallStatus,
  ToolCallUpdate,
  ToolCallDeltaUpdate,
} from "@ninide/shared-types";

export interface ToolCallPart {
  kind: "tool_call";
  toolCallId: string;
  title: string;
   
  toolKind: string;
  status: ToolCallStatus;
  content: ToolCallContent[];
  partial?: boolean;
  rawInput?: unknown;
}

export type StreamPart =
  | { kind: "text"; text: string }
  | { kind: "thought"; text: string }
  | ToolCallPart;

function isToolCallPart(part: StreamPart): part is ToolCallPart {
  return part.kind === "tool_call";
}

export interface StreamingMessage {
   
  id: string;

  role: "assistant";

  parts: StreamPart[];
   
  revision: number;

  startedAt: number;
   
  complete: boolean;
}

export interface StreamingState {
   
  message: StreamingMessage | null;

  lastUsage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number };
}

export const INITIAL_STREAMING_STATE: StreamingState = { message: null };

export interface ToolCallPatch {
  kind: "tool_call";
  status?: ToolCallStatus;
  partial?: boolean;
  rawInput?: unknown;
  title?: string;
  toolKind?: string;
  content?: ToolCallContent[];
}

export type StreamAction =
  | { type: "start"; id: string; at?: number }
  | { type: "delta"; text: string; part: "text" | "thought"; at?: number }
  | { type: "appendPart"; part: StreamPart }
  | { type: "updatePart"; toolCallId: string; patch: ToolCallPatch }
  | { type: "end" }
  | { type: "reset" }
  | { type: "usage"; usage: { promptTokens?: number; completionTokens?: number; totalTokens?: number } };

const emptyMessage = (id: string, at: number): StreamingMessage => ({
  id,
  role: "assistant",
  parts: [],
  revision: 0,
  startedAt: at,
  complete: false,
});

export function streamReducer(state: StreamingState, action: StreamAction): StreamingState {
  switch (action.type) {
    case "start": {
      const at = action.at ?? Date.now();
      return {
        message: { ...emptyMessage(action.id, at) },
        lastUsage: state.lastUsage,
      };
    }

    case "delta": {
      const msg = state.message;
      if (!msg || msg.complete) return state;
      const tail = msg.parts[msg.parts.length - 1];
      const nextPart: StreamPart | null =
        tail && tail.kind === action.part
          ? { ...tail, text: tail.text + action.text }
          : action.part === "text"
            ? { kind: "text", text: action.text }
            : { kind: "thought", text: action.text };
      const nextParts = tail && tail.kind === action.part
        ? msg.parts.slice(0, -1).concat(nextPart)
        : msg.parts.concat(nextPart);
      return {
        ...state,
        message: { ...msg, parts: nextParts, revision: msg.revision + 1 },
      };
    }

    case "appendPart": {
      const msg = state.message;
      if (!msg) return state;
      return {
        ...state,
        message: { ...msg, parts: [...msg.parts, action.part], revision: msg.revision + 1 },
      };
    }

    case "updatePart": {
      const msg = state.message;
      if (!msg) return state;
      const idx = msg.parts.findIndex((p) => isToolCallPart(p) && p.toolCallId === action.toolCallId);
      if (idx === -1) return state;

      const target = msg.parts[idx];
      if (!isToolCallPart(target)) return state;
      const next: ToolCallPart = { ...target, ...action.patch };
      const nextParts = msg.parts.slice();
      nextParts[idx] = next;
      return {
        ...state,
        message: { ...msg, parts: nextParts, revision: msg.revision + 1 },
      };
    }

    case "end": {
      const msg = state.message;
      if (!msg || msg.complete) return state;
      return { ...state, message: { ...msg, complete: true, revision: msg.revision + 1 } };
    }

    case "reset":
      return { ...INITIAL_STREAMING_STATE, lastUsage: undefined };

    case "usage":
      return { ...state, lastUsage: { ...state.lastUsage, ...action.usage } };
  }
}

export function deltaFromTextChunk(chunk: AgentMessageChunk): StreamAction | null {
  if (!chunk.content?.length) return null;
   
  const text = chunk.content.map((c) => c.text ?? "").join("");
  if (!text) return null;
  return { type: "delta", text, part: "text" };
}

export function deltaFromThoughtChunk(chunk: AgentThoughtChunk): StreamAction | null {
  if (!chunk.content?.length) return null;
  const text = chunk.content.map((c) => c.text ?? "").join("");
  if (!text) return null;
  return { type: "delta", text, part: "thought" };
}

export function appendPartFromToolCall(update: ToolCallUpdate): StreamAction {
  return {
    type: "appendPart",
    part: {
      kind: "tool_call",
      toolCallId: update.toolCallId,
      title: update.title,
      toolKind: update.kind,
      status: update.status,
      content: update.content ?? [],
      rawInput: update.rawInput,
      partial: update.status === "in_progress",
    },
  };
}

interface KnownToolCallPatch {
  status?: ToolCallStatus;
  partial?: boolean;
  partialResult?: unknown;
  rawInput?: unknown;
  content?: ToolCallContent[];
}

function pickKnownToolCallPatch(raw: unknown): KnownToolCallPatch {
  if (!raw || typeof raw !== "object") return {};
  const out: KnownToolCallPatch = {};
  const candidate = raw as Record<string, unknown>;
  if (typeof candidate["status"] === "string") {
    out.status = candidate["status"] as ToolCallStatus;
  }
  if (typeof candidate["partial"] === "boolean") {
    out.partial = candidate["partial"];
  }
  if ("partialResult" in candidate) {
    out.partialResult = candidate["partialResult"];
  }
  if ("rawInput" in candidate) {
    out.rawInput = candidate["rawInput"];
  }
  if (Array.isArray(candidate["content"])) {
    out.content = candidate["content"] as ToolCallContent[];
  }
  return out;
}

export function updatePartFromToolCallDelta(update: ToolCallDeltaUpdate): StreamAction {
  return {
    type: "updatePart",
    toolCallId: update.toolCallId,
    patch: { kind: "tool_call", ...pickKnownToolCallPatch(update.update) },
  };
}

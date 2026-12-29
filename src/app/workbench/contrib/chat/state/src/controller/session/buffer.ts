/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { streamReducer } from "@app/agentRpc/stream/streamingMessage";
import { IDLE_PHASE } from "@app/agentRpc/stream/agentPhase";
import { withSetValue } from "./snapshots";
import type { ChatMessage, MessagePart, SessionStoreSetter, UiSessionState, UserContentPart } from "./types";

let seq = 0;
export const nextMessageId = () => `m${Date.now()}_${seq++}`;

type StreamingDeltaKind = "text" | "thought";
let pendingDelta = "";
let deltaRafId: number | null = null;
let pendingDeltaKind: StreamingDeltaKind = "text";

export function clearDeltaSchedulers(): void {
  if (deltaRafId !== null) {
    if (typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(deltaRafId);
    }
    deltaRafId = null;
  }
}

export function discardStreamingBuffer(): void {
  clearDeltaSchedulers();
  pendingDelta = "";
  pendingDeltaKind = "text";
}

function mergeStreamingDelta(set: SessionStoreSetter, text: string, kind: StreamingDeltaKind = "text"): void {
  set((s) => {
    if (!s.streamingMessageId) return s;
    const idx = s.messages.findIndex((m) => m.id === s.streamingMessageId);
    if (idx === -1) return s;
    const target = s.messages[idx];
    const baseParts =
      kind === "text"
        ? target.parts.map((p) => (p.kind === "thought" && !p.complete ? { ...p, complete: true } : p))
        : target.parts;
    const last = baseParts[baseParts.length - 1];
    const newParts =
      last && last.kind === kind
        ? baseParts.slice(0, -1).concat({ kind, text: last.text + text })
        : baseParts.concat({ kind, text });
    const newMessages = s.messages.slice();
    newMessages[idx] = { ...target, parts: newParts };
    const nextStream = streamReducer(s.streamState, {
      type: "delta",
      text,
      part: kind,
    });
    return {
      messages: newMessages,
      streamState: nextStream === s.streamState ? s.streamState : nextStream,
    };
  });
}

export function flushStreamingBuffer(set: SessionStoreSetter): void {
  clearDeltaSchedulers();
  const text = pendingDelta;
  const kind = pendingDeltaKind;
  pendingDelta = "";
  if (text) mergeStreamingDelta(set, text, kind);
}

export function queueStreamingDelta(set: SessionStoreSetter, delta: string, kind: StreamingDeltaKind = "text"): void {
  if (kind !== pendingDeltaKind) {
    flushStreamingBuffer(set);
    pendingDeltaKind = kind;
  }
  pendingDelta += delta;
  if (deltaRafId !== null) return;
  if (typeof requestAnimationFrame === "function") {
    deltaRafId = requestAnimationFrame(() => {
      clearDeltaSchedulers();
      flushStreamingBuffer(set);
    });
  } else {
    flushStreamingBuffer(set);
    deltaRafId = null;
  }
}

export function stripTrailingAttemptParts(parts: MessagePart[]): MessagePart[] {
  let lastToolIdx = -1;
  for (let i = parts.length - 1; i >= 0; i--) {
    if (parts[i]?.kind === "tool_call") {
      lastToolIdx = i;
      break;
    }
  }
  return lastToolIdx >= 0 ? parts.slice(0, lastToolIdx + 1) : [];
}

/**
 * Reconciles a completed text/thought block into existing message parts without
 * duplicating blocks when provider adapters emit late `*_end` events out of order
 * (e.g. `thinking_end` arriving after `text_delta`).
 */
export function reconcilePartList(
  rawParts: MessagePart[],
  kind: "text" | "thought",
  blockText: string,
): MessagePart[] {
  const parts =
    kind === "text"
      ? rawParts.map((p) => (p.kind === "thought" && !p.complete ? { ...p, complete: true } : p))
      : rawParts;
  const makePart = (text: string): MessagePart =>
    kind === "thought" ? { kind: "thought", text, complete: true } : { kind: "text", text };

  const tail = parts[parts.length - 1];
  if (tail && tail.kind === kind) {
    if (tail.text === blockText || tail.text.trim() === blockText.trim()) {
      return tail.kind === "thought" && !tail.complete ? parts.slice(0, -1).concat(makePart(tail.text)) : parts;
    }
    if (blockText.startsWith(tail.text) || (!tail.text.includes(blockText) && blockText.length >= tail.text.length)) {
      return parts.slice(0, -1).concat(makePart(blockText));
    }
    return tail.kind === "thought" && !tail.complete ? parts.slice(0, -1).concat(makePart(tail.text)) : parts;
  }

  let lastToolIdx = -1;
  for (let i = parts.length - 1; i >= 0; i--) {
    if (parts[i]?.kind === "tool_call") {
      lastToolIdx = i;
      break;
    }
  }

  let lastIdx = -1;
  for (let i = parts.length - 1; i > lastToolIdx; i--) {
    if (parts[i]?.kind === kind) {
      lastIdx = i;
      break;
    }
  }
  if (lastIdx === -1 && kind === "thought") {
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      if (p?.kind === "text") break;
      if (p?.kind === "thought" && (!p.complete || p.text.trim() === blockText.trim())) {
        lastIdx = i;
        break;
      }
    }
  }
  if (lastIdx !== -1) {
    const existing = parts[lastIdx]!;
    if (existing.kind === kind) {
      if (existing.text === blockText || existing.text.trim() === blockText.trim() || existing.text.includes(blockText)) {
        if (existing.kind === "thought" && !existing.complete) {
          const next = parts.slice();
          next[lastIdx] = makePart(existing.text);
          return next;
        }
        return parts;
      }
      if (blockText.startsWith(existing.text) || blockText.length >= existing.text.length) {
        const next = parts.slice();
        next[lastIdx] = makePart(blockText);
        return next;
      }
    }
  }

  return parts.concat(makePart(blockText));
}

export function findFinalisableAssistant(state: UiSessionState): ChatMessage | null {
  if (state.streamingMessageId) {
    const m = state.messages.find((x) => x.id === state.streamingMessageId);
    if (m) return m;
  }
  for (let i = state.messages.length - 1; i >= 0; i--) {
    const m = state.messages[i];
    if (m.role === "assistant" && !m.complete) return m;
  }
  return null;
}

export function cleanupOrphanHistory(messages: ChatMessage[]): ChatMessage[] {
  if (messages.length === 0) return messages;
  const lastIdx = messages.length - 1;
  const last = messages[lastIdx];
  if (last.role !== "assistant" || last.complete || last.parts.length > 0 || last.error) {
    return messages;
  }
  const out = messages.slice();
  out[lastIdx] = {
    ...last,
    parts: [{ kind: "text", text: "(Previous response was incomplete and was automatically finalized)" }],
    complete: true,
  };
  return out;
}

export function buildOptimisticBubble(content: UserContentPart[]): ChatMessage {
  const parts: MessagePart[] = content.flatMap((part): MessagePart[] => {
    if (part.type === "text") return [{ kind: "text", text: part.text }];
    if (part.type === "file" || part.type === "image") {
      return [{
        kind: "file",
        name: part.name ?? (part.type === "image" ? "image" : "attachment"),
        mediaType: part.mediaType,
        data: part.data,
      }];
    }
    return [];
  });
  return { id: nextMessageId(), role: "user", parts, complete: true, createdAt: Date.now() };
}

export function finalizeIdleStreamPatch(
  s: Pick<UiSessionState, "sessionId" | "runningSessionIds" | "streamState">,
) {
  return {
    streamingMessageId: null,
    streaming: false,
    phase: IDLE_PHASE,
    runningSessionIds: s.sessionId
      ? withSetValue(s.runningSessionIds, s.sessionId, false)
      : s.runningSessionIds,
    streamState: streamReducer(s.streamState, { type: "end" }),
  };
}

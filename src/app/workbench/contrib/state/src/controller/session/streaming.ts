/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { INITIAL_STREAMING_STATE, streamReducer } from "@app/agent-rpc/stream/streaming-message";
import type { ToolCallContent } from "@app/shared-types";
import {
  findFinalisableAssistant,
  flushStreamingBuffer,
  discardStreamingBuffer,
  finalizeIdleStreamPatch,
  nextMessageId,
  queueStreamingDelta,
  reconcilePartList,
  stripTrailingAttemptParts,
} from "./buffer";
import { armedRetryResetSessionIds, sessionSnapshots, writeSessionSlice } from "./snapshots";
import type {
  ChatMessage,
  SessionSlice,
  SessionStoreGetter,
  SessionStoreSetter,
  ToolCallView,
  UiSessionActions,
} from "./types";

type StreamingActionKeys =
  | "beginStreamingMessage"
  | "armStreamingRetryReset"
  | "consumeStreamingRetryReset"
  | "resetStreamingAttemptForRetry"
  | "appendStreamingDelta"
  | "reconcileStreamingText"
  | "reconcileStreamingThought"
  | "completeStreamingThoughts"
  | "finishStreamingMessage"
  | "attachCriticVerdict"
  | "setLiveFocus"
  | "attachCompactionNotice"
  | "abandonStreamingMessage"
  | "applyStreamAction"
  | "streamingMessage";

export function createStreamingSessionActions(
  set: SessionStoreSetter,
  get: SessionStoreGetter,
): Pick<UiSessionActions, StreamingActionKeys> {
  return {
    beginStreamingMessage: () => {
      discardStreamingBuffer();
      const id = nextMessageId();
      set((s) => ({
        messages: [...s.messages, { id, role: "assistant", parts: [], complete: false, createdAt: Date.now() }],
        streamingMessageId: id,
        streamState: streamReducer(s.streamState, { type: "start", id }),
      }));
      return id;
    },

    armStreamingRetryReset: (targetSessionId) => {
      const sid = targetSessionId ?? get().sessionId;
      if (sid) armedRetryResetSessionIds.add(sid);
    },

    consumeStreamingRetryReset: (targetSessionId) => {
      const sid = targetSessionId ?? get().sessionId;
      if (!sid || !armedRetryResetSessionIds.delete(sid)) return;
      get().resetStreamingAttemptForRetry(sid);
    },

    resetStreamingAttemptForRetry: (targetSessionId) => {
      discardStreamingBuffer();
      set((s) => {
        if (!targetSessionId || s.sessionId === targetSessionId) {
          const target = findFinalisableAssistant(s);
          if (!target) return s;
          const stripped = stripTrailingAttemptParts(target.parts);
          if (stripped.length === target.parts.length) return s;
          return {
            messages: s.messages.map((m) => (m.id === target.id ? { ...m, parts: stripped } : m)),
            ...(s.streamingMessageId
              ? { streamState: streamReducer(INITIAL_STREAMING_STATE, { type: "start", id: s.streamingMessageId }) }
              : {}),
          };
        }
        const slice = sessionSnapshots.get(targetSessionId) ?? s.sessionSlices[targetSessionId];
        if (!slice) return s;
        const targetId = slice.streamingMessageId;
        const target = targetId
          ? slice.messages.find((m) => m.id === targetId)
          : [...slice.messages].reverse().find((m) => m.role === "assistant" && !m.complete);
        if (!target) return s;
        const stripped = stripTrailingAttemptParts(target.parts);
        if (stripped.length === target.parts.length) return s;
        const nextSlice: SessionSlice = {
          ...slice,
          messages: slice.messages.map((m) => (m.id === target.id ? { ...m, parts: stripped } : m)),
          ...(targetId
            ? { streamState: streamReducer(INITIAL_STREAMING_STATE, { type: "start", id: targetId }) }
            : {}),
        };
        return {
          sessionSlices: writeSessionSlice(s.sessionSlices, targetSessionId, nextSlice, {
            activeSessionId: s.sessionId,
            runningSessionIds: s.runningSessionIds,
            pendingSessionIds: s.pendingSessionIds,
          }),
        };
      });
    },

    appendStreamingDelta: (delta, kind = "text") => {
      if (!get().streamingMessageId) return;
      queueStreamingDelta(set, delta, kind);
    },

    reconcileStreamingText: (blockText) => {
      if (!blockText) return;
      flushStreamingBuffer(set);
      if (!get().streamingMessageId) {
        get().beginStreamingMessage();
      }
      set((cur) => {
        const targetId = cur.streamingMessageId;
        if (!targetId) return cur;
        let changed = false;
        const messages = cur.messages.map((m) => {
          if (m.id !== targetId) return m;
          const nextParts = reconcilePartList(m.parts, "text", blockText);
          if (nextParts === m.parts) return m;
          changed = true;
          return { ...m, parts: nextParts };
        });
        return changed ? { messages } : cur;
      });
    },

    reconcileStreamingThought: (blockText) => {
      if (!blockText) return;
      flushStreamingBuffer(set);
      if (!get().streamingMessageId) {
        get().beginStreamingMessage();
      }
      set((cur) => {
        const targetId = cur.streamingMessageId;
        if (!targetId) return cur;
        let changed = false;
        const messages = cur.messages.map((m) => {
          if (m.id !== targetId) return m;
          const nextParts = reconcilePartList(m.parts, "thought", blockText);
          if (nextParts === m.parts) return m;
          changed = true;
          return { ...m, parts: nextParts };
        });
        return changed ? { messages } : cur;
      });
    },

    completeStreamingThoughts: () => {
      flushStreamingBuffer(set);
      set((s) => {
        const targetId = s.streamingMessageId;
        if (!targetId) return s;
        let changed = false;
        const messages = s.messages.map((m) => {
          if (m.id !== targetId) return m;
          const hasOpenThought = m.parts.some((p) => p.kind === "thought" && !p.complete);
          if (!hasOpenThought) return m;
          changed = true;
          return {
            ...m,
            parts: m.parts.map((p) => (p.kind === "thought" && !p.complete ? { ...p, complete: true } : p)),
          };
        });
        const nextPhase = s.phase.kind === "thinking" ? ({ kind: "working" } as const) : s.phase;
        if (!changed && nextPhase === s.phase) return s;
        return {
          ...(changed ? { messages } : {}),
          ...(nextPhase !== s.phase ? { phase: nextPhase } : {}),
        };
      });
    },

    finishStreamingMessage: (meta) => {
      const activeSid = get().sessionId;
      if (activeSid) armedRetryResetSessionIds.delete(activeSid);
      flushStreamingBuffer(set);
      set((s) => {
        const target = findFinalisableAssistant(s);
        if (!target) {
          return finalizeIdleStreamPatch(s);
        }
        const completedAt = Date.now();
        const extra: {
          modelId?: string;
          outputTokens?: number;
          inputTokens?: number;
          durationMs?: number;
        } = {};
        if (meta?.modelId) extra.modelId = meta.modelId;
        if (typeof meta?.outputTokens === "number" && meta.outputTokens > 0) extra.outputTokens = meta.outputTokens;
        if (typeof meta?.inputTokens === "number" && meta.inputTokens > 0) extra.inputTokens = meta.inputTokens;
        if (typeof meta?.durationMs === "number" && Number.isFinite(meta.durationMs) && meta.durationMs > 0) {
          extra.durationMs = meta.durationMs;
        }
        const nextMessages = s.messages.map((m) =>
          m.id === target.id
            ? {
                ...m,
                parts: m.parts.map((part) =>
                  part.kind === "tool_call" && part.toolCall.status === "in_progress"
                    ? {
                        ...part,
                        toolCall: {
                          ...part.toolCall,
                          status: "completed" as const,
                          partial: false,
                          completedAt: part.toolCall.completedAt ?? completedAt,
                        },
                      }
                    : part,
                ),
                complete: true,
                completedAt,
                activeFocus: undefined,
                ...extra,
              }
            : m,
        );
        return {
          messages: nextMessages,
          ...finalizeIdleStreamPatch(s),
        };
      });
    },

    attachCriticVerdict: (targetSessionId, verdict) => {
      set((s) => {
        if (targetSessionId && s.sessionId && targetSessionId !== s.sessionId) return s;
        const next = [...s.messages];
        for (let i = next.length - 1; i >= 0; i--) {
          if (next[i]?.role === "assistant") {
            next[i] = { ...next[i]!, criticVerdict: verdict };
            return { messages: next };
          }
        }
        return s;
      });
    },

    attachCompactionNotice: (targetSessionId, notice) => {
      set((s) => {
        if (targetSessionId && s.sessionId && targetSessionId !== s.sessionId) return s;
        const next = [...s.messages];
        for (let i = next.length - 1; i >= 0; i--) {
          if (next[i]?.role === "assistant") {
            next[i] = { ...next[i]!, compactionNotice: notice };
            return { messages: next };
          }
        }
        return s;
      });
    },

    setLiveFocus: (targetSessionId, focus) => {
      const cleaned = focus.replace(/\s+/g, " ").trim();
      if (!cleaned) return;
      set((s) => {
        if (targetSessionId && s.sessionId && targetSessionId !== s.sessionId) return s;
        const next = [...s.messages];
        for (let i = next.length - 1; i >= 0; i--) {
          if (next[i]?.role === "assistant" && !next[i]?.complete) {
            next[i] = { ...next[i]!, activeFocus: cleaned };
            return { messages: next };
          }
        }
        return s;
      });
    },

    abandonStreamingMessage: (reason, error) => {
      const activeSid = get().sessionId;
      if (activeSid) armedRetryResetSessionIds.delete(activeSid);
      flushStreamingBuffer(set);
      set((s) => {
        const target = findFinalisableAssistant(s);
        if (!target) {
          if (!error) return finalizeIdleStreamPatch(s);
          const now = Date.now();
          const last = s.messages[s.messages.length - 1];
          if (last?.role === "assistant" && last.error) {
            return {
              messages: s.messages.map((m, idx) =>
                idx === s.messages.length - 1 ? { ...m, complete: true, completedAt: now, error } : m,
              ),
              error: null,
              ...finalizeIdleStreamPatch(s),
            };
          }
          const errorMessage: ChatMessage = {
            id: nextMessageId(),
            role: "assistant",
            parts: [],
            complete: true,
            createdAt: now,
            completedAt: now,
            error,
          };
          return {
            messages: [...s.messages, errorMessage],
            error: null,
            ...finalizeIdleStreamPatch(s),
          };
        }

        const completedAt = Date.now();
        const nextError = error ?? (target.error?.message ? target.error : undefined);
        const finalizedParts = target.parts.map((p) => {
          if (p.kind === "thought" && !p.complete) return { ...p, complete: true };
          if (p.kind === "tool_call" && p.toolCall.status === "in_progress") {
            return {
              ...p,
              toolCall: {
                ...p.toolCall,
                status: (nextError ? "failed" : "completed") as "failed" | "completed",
                partial: false,
                completedAt: p.toolCall.completedAt ?? completedAt,
              },
            };
          }
          return p;
        });
        const parts =
          finalizedParts.length > 0
            ? finalizedParts
            : nextError
              ? []
              : [{ kind: "text" as const, text: `(Interrupted: ${reason})` }];

        return {
          messages: s.messages.map((m) =>
            m.id === target.id
              ? { ...m, parts, complete: true, completedAt, ...(nextError ? { error: nextError } : {}) }
              : m,
          ),
          ...(nextError ? { error: null } : {}),
          ...finalizeIdleStreamPatch(s),
        };
      });
    },

    applyStreamAction: (action) => {
      set((s) => ({ streamState: streamReducer(s.streamState, action) }));
    },

    streamingMessage: (): ChatMessage | null => {
      const streaming = get().streamState.message;
      if (!streaming) return null;
      const parts: ChatMessage["parts"] = streaming.parts.map((p: {
        kind: string;
        text?: string;
        toolCallId?: string;
        title?: string;
        toolKind?: string;
        status?: ToolCallView["status"];
        content?: ToolCallContent[];
        rawInput?: unknown;
        partial?: boolean;
      }) => {
        if (p.kind === "text") return { kind: "text", text: p.text ?? "" };
        if (p.kind === "thought") return { kind: "thought", text: p.text ?? "" };
        return {
          kind: "tool_call",
          toolCall: {
            toolCallId: p.toolCallId ?? "",
            title: p.title ?? "tool",
            kind: p.toolKind ?? "tool",
            status: p.status ?? "in_progress",
            content: p.content ?? [],
            rawInput: p.rawInput,
            partial: p.partial,
            partialResult: undefined,
          },
        };
      });
      return {
        id: streaming.id,
        role: "assistant",
        parts,
        complete: streaming.complete,
      };
    },
  };
}

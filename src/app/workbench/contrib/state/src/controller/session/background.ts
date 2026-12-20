/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { INITIAL_STREAMING_STATE } from "@app/agent-rpc/stream/streaming-message";
import { IDLE_PHASE, phaseReducer } from "@app/agent-rpc/stream/agent-phase";
import { buildOptimisticBubble, cleanupOrphanHistory, nextMessageId, reconcilePartList } from "./buffer";
import {
  cancelledTurnSessionIds,
  createEmptySlice,
  deleteSnapshotRecency,
  sessionSnapshots,
  setPinnedSnapshots,
  withSetValue,
  writeSessionSlice,
} from "./snapshots";
import type {
  ChatMessage,
  MessagePart,
  SessionSlice,
  SessionStoreGetter,
  SessionStoreSetter,
  ToolCallView,
  UiSessionActions,
} from "./types";

type BackgroundActionKeys =
  | "applyBackgroundPhaseEvent"
  | "applyBackgroundDelta"
  | "reconcileBackgroundText"
  | "reconcileBackgroundThought"
  | "completeBackgroundThoughts"
  | "applyBackgroundUsage"
  | "applyBackgroundToolCall"
  | "finishBackgroundStreaming"
  | "abandonBackgroundStreaming"
  | "hasSessionSnapshot"
  | "evictSessionSnapshot"
  | "setPinnedSnapshotSessions"
  | "pushOptimisticToSession"
  | "setSessionStreaming"
  | "setSessionError"
  | "loadHistoryIntoSession";

export function createBackgroundSessionActions(
  set: SessionStoreSetter,
  get: SessionStoreGetter,
): Pick<UiSessionActions, BackgroundActionKeys> {
  return {
    applyBackgroundPhaseEvent: (sessionId, event) => {
      set((s) => {
        const slice = sessionSnapshots.get(sessionId) ?? createEmptySlice();
        const nextPhase = phaseReducer(slice.phase, event);
        if (nextPhase === slice.phase) return {};
        const nextSlice: SessionSlice = {
          ...slice,
          phase: nextPhase,
          streaming: nextPhase.kind !== "idle",
        };
        return {
          sessionSlices: writeSessionSlice(s.sessionSlices, sessionId, nextSlice),
          runningSessionIds: withSetValue(s.runningSessionIds, sessionId, nextPhase.kind !== "idle"),
        };
      });
    },

    applyBackgroundDelta: (sessionId, delta, kind = "text") => {
      if (!delta) return;
      set((s) => {
        const slice = sessionSnapshots.get(sessionId) ?? createEmptySlice();
        let msgId = slice.streamingMessageId;
        let messages = slice.messages;
        if (!msgId) {
          msgId = nextMessageId();
          messages = messages.concat({
            id: msgId,
            role: "assistant",
            parts: [],
            complete: false,
            createdAt: Date.now(),
          });
        }
        const idx = messages.findIndex((m) => m.id === msgId);
        if (idx !== -1) {
          const target = messages[idx];
          const last = target.parts[target.parts.length - 1];
          const newParts =
            last && last.kind === kind
              ? target.parts.slice(0, -1).concat({ kind, text: last.text + delta })
              : target.parts.concat({ kind, text: delta });
          messages = messages.slice();
          messages[idx] = { ...target, parts: newParts };
        }
        const nextSlice: SessionSlice = {
          ...slice,
          streaming: true,
          streamingMessageId: msgId,
          messages,
          phase: { kind: kind === "thought" ? "thinking" : "explaining" },
        };
        return {
          sessionSlices: writeSessionSlice(s.sessionSlices, sessionId, nextSlice),
          runningSessionIds: withSetValue(s.runningSessionIds, sessionId, true),
        };
      });
    },

    reconcileBackgroundText: (sessionId, blockText) => {
      if (!blockText) return;
      set((s) => {
        const slice = sessionSnapshots.get(sessionId) ?? createEmptySlice();
        let msgId = slice.streamingMessageId;
        const messages = slice.messages.slice();
        if (!msgId) {
          msgId = nextMessageId();
          messages.push({
            id: msgId,
            role: "assistant",
            parts: [{ kind: "text", text: blockText }],
            complete: false,
            createdAt: Date.now(),
          });
        } else {
          const idx = messages.findIndex((m) => m.id === msgId);
          if (idx !== -1) {
            const target = messages[idx];
            const nextParts = reconcilePartList(target.parts, "text", blockText);
            if (nextParts !== target.parts) {
              messages[idx] = { ...target, parts: nextParts };
            }
          }
        }
        const nextSlice: SessionSlice = {
          ...slice,
          streaming: true,
          streamingMessageId: msgId,
          messages,
          phase: { kind: "explaining" },
        };
        return {
          sessionSlices: writeSessionSlice(s.sessionSlices, sessionId, nextSlice),
          runningSessionIds: withSetValue(s.runningSessionIds, sessionId, true),
        };
      });
    },

    reconcileBackgroundThought: (sessionId, blockText) => {
      if (!blockText) return;
      set((s) => {
        const slice = sessionSnapshots.get(sessionId) ?? createEmptySlice();
        let msgId = slice.streamingMessageId;
        const messages = slice.messages.slice();
        if (!msgId) {
          msgId = nextMessageId();
          messages.push({
            id: msgId,
            role: "assistant",
            parts: [{ kind: "thought", text: blockText, complete: true }],
            complete: false,
            createdAt: Date.now(),
          });
        } else {
          const idx = messages.findIndex((m) => m.id === msgId);
          if (idx !== -1) {
            const target = messages[idx];
            const nextParts = reconcilePartList(target.parts, "thought", blockText);
            if (nextParts !== target.parts) {
              messages[idx] = { ...target, parts: nextParts };
            }
          }
        }
        const nextSlice: SessionSlice = {
          ...slice,
          streaming: true,
          streamingMessageId: msgId,
          messages,
        };
        return {
          sessionSlices: writeSessionSlice(s.sessionSlices, sessionId, nextSlice),
          runningSessionIds: withSetValue(s.runningSessionIds, sessionId, true),
        };
      });
    },

    completeBackgroundThoughts: (sessionId) => {
      set((s) => {
        const slice = sessionSnapshots.get(sessionId);
        if (!slice || slice.phase.kind !== "thinking") return {};
        return {
          sessionSlices: writeSessionSlice(s.sessionSlices, sessionId, {
            ...slice,
            phase: { kind: "working" },
          }),
        };
      });
    },

    applyBackgroundUsage: (sessionId, usage) => {
      set((s) => {
        const slice = sessionSnapshots.get(sessionId);
        if (!slice || !slice.streamingMessageId) return {};
        const msgId = slice.streamingMessageId;
        const messages = slice.messages.map((m) =>
          m.id === msgId
            ? {
                ...m,
                ...(usage.inputTokens !== undefined ? { inputTokens: usage.inputTokens } : {}),
                ...(usage.outputTokens !== undefined ? { outputTokens: usage.outputTokens } : {}),
              }
            : m,
        );
        return {
          sessionSlices: writeSessionSlice(s.sessionSlices, sessionId, { ...slice, messages }),
        };
      });
    },

    applyBackgroundToolCall: (sessionId, tc) => {
      set((s) => {
        const slice = sessionSnapshots.get(sessionId) ?? createEmptySlice();
        let msgId = slice.streamingMessageId;
        const messages = slice.messages.slice();
        if (!msgId) {
          msgId = nextMessageId();
          messages.push({
            id: msgId,
            role: "assistant",
            parts: [],
            complete: false,
            createdAt: Date.now(),
          });
        }
        const idx = messages.findIndex((m) => m.id === msgId);
        if (idx !== -1) {
          const target = messages[idx];
          const existingPartIdx = target.parts.findIndex(
            (p) => p.kind === "tool_call" && p.toolCall.toolCallId === tc.toolCallId,
          );
          const rawUpdate = tc as ToolCallView & {
            update?: {
              partial?: boolean;
              partialResult?: unknown;
              rawInput?: unknown;
              startedAt?: number;
              completedAt?: number;
              durationMs?: number;
            };
          };
          const newParts = target.parts.slice();
          if (existingPartIdx >= 0) {
            const existing = target.parts[existingPartIdx] as Extract<MessagePart, { kind: "tool_call" }>;
            const prevTc = existing.toolCall;
            const nextStatus = tc.status ?? prevTc.status;
            const nextRawInput = rawUpdate.update?.rawInput ?? tc.rawInput;
            const hasRawInput =
              nextRawInput !== undefined &&
              nextRawInput !== null &&
              !(
                typeof nextRawInput === "object" &&
                !Array.isArray(nextRawInput) &&
                Object.keys(nextRawInput as Record<string, unknown>).length === 0
              );
            const nextContent =
              Array.isArray(tc.content) && tc.content.length > 0
                ? tc.content
                : Array.isArray(tc.content) && nextStatus !== "in_progress"
                  ? tc.content
                  : prevTc.content;
            const isTerminal =
              (nextStatus === "completed" || nextStatus === "failed") &&
              prevTc.completedAt === undefined;
            const isPartial = rawUpdate.update?.partial ?? tc.partial;
            const partialResult = rawUpdate.update?.partialResult ?? tc.partialResult;
            const startedAtUpdate =
              typeof rawUpdate.update?.startedAt === "number"
                ? rawUpdate.update.startedAt
                : typeof tc.startedAt === "number"
                  ? tc.startedAt
                  : undefined;
            const completedAtUpdate =
              typeof rawUpdate.update?.completedAt === "number"
                ? rawUpdate.update.completedAt
                : typeof tc.completedAt === "number"
                  ? tc.completedAt
                  : undefined;
            const durationMsUpdate =
              typeof rawUpdate.update?.durationMs === "number"
                ? rawUpdate.update.durationMs
                : typeof tc.durationMs === "number"
                  ? tc.durationMs
                  : undefined;
            newParts[existingPartIdx] = {
              kind: "tool_call",
              toolCall: {
                ...prevTc,
                title: tc.title || prevTc.title,
                kind: tc.kind || prevTc.kind,
                status: prevTc.status !== "in_progress" ? prevTc.status : nextStatus,
                content: nextContent,
                ...(startedAtUpdate !== undefined && (nextStatus === "in_progress" || prevTc.startedAt === undefined)
                  ? { startedAt: startedAtUpdate }
                  : {}),
                ...(hasRawInput ? { rawInput: nextRawInput } : {}),
                ...(isPartial !== undefined ? { partial: isPartial } : {}),
                ...(partialResult !== undefined ? { partialResult } : {}),
                ...(isTerminal
                  ? { completedAt: completedAtUpdate ?? Date.now(), partial: false }
                  : completedAtUpdate !== undefined
                    ? { completedAt: completedAtUpdate }
                    : {}),
                ...(durationMsUpdate !== undefined ? { durationMs: durationMsUpdate } : {}),
              },
            };
          } else {
            newParts.push({
              kind: "tool_call",
              toolCall: {
                toolCallId: tc.toolCallId,
                title: tc.title || "tool",
                kind: tc.kind || "tool",
                status: tc.status || "in_progress",
                content: Array.isArray(tc.content) ? tc.content : [],
                ...(tc.rawInput !== undefined ? { rawInput: tc.rawInput } : {}),
                startedAt: tc.startedAt ?? rawUpdate.update?.startedAt ?? Date.now(),
                ...(typeof tc.completedAt === "number"
                  ? { completedAt: tc.completedAt }
                  : typeof rawUpdate.update?.completedAt === "number"
                    ? { completedAt: rawUpdate.update.completedAt }
                    : {}),
                ...(typeof tc.durationMs === "number"
                  ? { durationMs: tc.durationMs }
                  : typeof rawUpdate.update?.durationMs === "number"
                    ? { durationMs: rawUpdate.update.durationMs }
                    : {}),
              },
            });
          }
          messages[idx] = { ...target, parts: newParts };
        }
        const nextSlice: SessionSlice = {
          ...slice,
          streaming: true,
          streamingMessageId: msgId,
          messages,
          phase: { kind: "working" },
        };
        return {
          sessionSlices: writeSessionSlice(s.sessionSlices, sessionId, nextSlice),
          runningSessionIds: withSetValue(s.runningSessionIds, sessionId, true),
        };
      });
    },

    finishBackgroundStreaming: (sessionId, meta) => {
      set((s) => {
        const slice = sessionSnapshots.get(sessionId);
        let nextSlices = s.sessionSlices;
        if (slice) {
          const msgId = slice.streamingMessageId;
          const completedAt = Date.now();
          const messages = msgId
            ? slice.messages.map((m) =>
                m.id === msgId
                  ? {
                      ...m,
                      parts: m.parts.map((p) => {
                        if (p.kind === "thought" && !p.complete) return { ...p, complete: true };
                        if (p.kind === "tool_call" && p.toolCall.status === "in_progress") {
                          return {
                            ...p,
                            toolCall: {
                              ...p.toolCall,
                              status: "completed" as const,
                              partial: false,
                              completedAt: p.toolCall.completedAt ?? completedAt,
                            },
                          };
                        }
                        return p;
                      }),
                      complete: true,
                      completedAt,
                      ...(meta?.modelId ? { modelId: meta.modelId } : {}),
                      ...(meta?.outputTokens !== undefined ? { outputTokens: meta.outputTokens } : {}),
                      ...(meta?.inputTokens !== undefined ? { inputTokens: meta.inputTokens } : {}),
                      ...(typeof meta?.durationMs === "number" && Number.isFinite(meta.durationMs) && meta.durationMs > 0
                        ? { durationMs: meta.durationMs }
                        : {}),
                    }
                  : m,
              )
            : slice.messages;
          nextSlices = writeSessionSlice(nextSlices, sessionId, {
            ...slice,
            streaming: false,
            streamingMessageId: null,
            phase: IDLE_PHASE,
            messages,
          });
        }
        return {
          sessionSlices: nextSlices,
          runningSessionIds: withSetValue(s.runningSessionIds, sessionId, false),
          unreadCompletedSessionIds: withSetValue(s.unreadCompletedSessionIds, sessionId, true),
          erroredSessionIds: withSetValue(s.erroredSessionIds, sessionId, false),
        };
      });
    },

    abandonBackgroundStreaming: (sessionId, reason, error) => {
      set((s) => {
        const slice = sessionSnapshots.get(sessionId) ?? s.sessionSlices[sessionId] ?? createEmptySlice();
        const msgId = slice.streamingMessageId;
        const completedAt = Date.now();
        let target = msgId ? slice.messages.find((m) => m.id === msgId) : undefined;
        if (!target) {
          for (let i = slice.messages.length - 1; i >= 0; i--) {
            if (slice.messages[i].role === "assistant" && !slice.messages[i].complete) {
              target = slice.messages[i];
              break;
            }
          }
        }
        let messages: ChatMessage[];
        if (!target && error) {
          const last = slice.messages[slice.messages.length - 1];
          if (last?.role === "assistant" && last.error) {
            messages = slice.messages.map((m, idx) =>
              idx === slice.messages.length - 1 ? { ...m, complete: true, completedAt, error } : m,
            );
          } else {
            messages = [
              ...slice.messages,
              {
                id: nextMessageId(),
                role: "assistant",
                parts: [],
                complete: true,
                createdAt: completedAt,
                completedAt,
                error,
              },
            ];
          }
        } else if (target) {
          const targetId = target.id;
          messages = slice.messages.map((m) => {
            if (m.id !== targetId) return m;
            const finalizedParts = m.parts.map((p) => {
              if (p.kind === "thought" && !p.complete) return { ...p, complete: true };
              if (p.kind === "tool_call" && p.toolCall.status === "in_progress") {
                return {
                  ...p,
                  toolCall: {
                    ...p.toolCall,
                    status: (error ? "failed" : "completed") as "failed" | "completed",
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
                : error
                  ? []
                  : [{ kind: "text" as const, text: `(Interrupted: ${reason})` }];
            const nextError = error ?? (m.error?.message ? m.error : undefined);
            return {
              ...m,
              parts,
              complete: true,
              completedAt,
              ...(nextError ? { error: nextError } : {}),
            };
          });
        } else {
          messages = slice.messages;
        }
        const nextSlices = writeSessionSlice(s.sessionSlices, sessionId, {
          ...slice,
          streaming: false,
          streamingMessageId: null,
          phase: IDLE_PHASE,
          error: error ? null : slice.error,
          messages,
        });
        return {
          sessionSlices: nextSlices,
          runningSessionIds: withSetValue(s.runningSessionIds, sessionId, false),
          unreadCompletedSessionIds: withSetValue(s.unreadCompletedSessionIds, sessionId, true),
          erroredSessionIds: withSetValue(s.erroredSessionIds, sessionId, Boolean(error)),
        };
      });
    },

    hasSessionSnapshot: (sessionId) => sessionSnapshots.has(sessionId),

    evictSessionSnapshot: (sessionId) => {
      if (!sessionId) return;
      sessionSnapshots.delete(sessionId);
      deleteSnapshotRecency(sessionId);
      cancelledTurnSessionIds.delete(sessionId);
      set((s) => {
        if (!Object.prototype.hasOwnProperty.call(s.sessionSlices, sessionId)) return s;
        const nextSlices = { ...s.sessionSlices };
        delete nextSlices[sessionId];
        return { sessionSlices: nextSlices };
      });
    },

    setPinnedSnapshotSessions: (sessionIds) => {
      setPinnedSnapshots(sessionIds);
    },

    pushOptimisticToSession: (targetSessionId, content, streaming = true) => {
      if (streaming) cancelledTurnSessionIds.delete(targetSessionId);
      const bubble = buildOptimisticBubble(content);
      set((s) => {
        if (s.sessionId === targetSessionId) {
          return {
            optimisticBubble: bubble,
            messages: [...s.messages, bubble],
            ...(streaming
              ? {
                  streaming: true,
                  phase: s.phase.kind === "idle" ? { kind: "working" as const } : s.phase,
                  runningSessionIds: withSetValue(s.runningSessionIds, targetSessionId, true),
                  erroredSessionIds: withSetValue(s.erroredSessionIds, targetSessionId, false),
                }
              : {}),
          };
        }
        const slice = sessionSnapshots.get(targetSessionId) ?? createEmptySlice();
        const nextSlice: SessionSlice = {
          ...slice,
          optimisticBubble: bubble,
          messages: [...slice.messages, bubble],
          ...(streaming
            ? {
                streaming: true,
                phase: slice.phase.kind === "idle" ? { kind: "working" as const } : slice.phase,
              }
            : {}),
        };
        return {
          sessionSlices: writeSessionSlice(s.sessionSlices, targetSessionId, nextSlice),
          ...(streaming
            ? {
                runningSessionIds: withSetValue(s.runningSessionIds, targetSessionId, true),
                erroredSessionIds: withSetValue(s.erroredSessionIds, targetSessionId, false),
              }
            : {}),
        };
      });
      return bubble.id;
    },

    setSessionStreaming: (targetSessionId, streaming) => {
      if (streaming) cancelledTurnSessionIds.delete(targetSessionId);
      set((s) => {
        if (s.sessionId === targetSessionId) {
          return {
            streaming,
            phase: streaming ? (s.phase.kind === "idle" ? { kind: "working" as const } : s.phase) : IDLE_PHASE,
            runningSessionIds: withSetValue(s.runningSessionIds, targetSessionId, streaming),
            erroredSessionIds: streaming
              ? withSetValue(s.erroredSessionIds, targetSessionId, false)
              : s.erroredSessionIds,
          };
        }
        const slice = sessionSnapshots.get(targetSessionId) ?? createEmptySlice();
        const nextSlice: SessionSlice = {
          ...slice,
          streaming,
          phase: streaming ? (slice.phase.kind === "idle" ? { kind: "working" as const } : slice.phase) : IDLE_PHASE,
        };
        return {
          sessionSlices: writeSessionSlice(s.sessionSlices, targetSessionId, nextSlice),
          runningSessionIds: withSetValue(s.runningSessionIds, targetSessionId, streaming),
          erroredSessionIds: streaming
            ? withSetValue(s.erroredSessionIds, targetSessionId, false)
            : s.erroredSessionIds,
        };
      });
    },

    setSessionError: (targetSessionId, error) => {
      set((s) => {
        if (s.sessionId === targetSessionId) return { error };
        const slice = sessionSnapshots.get(targetSessionId) ?? createEmptySlice();
        return {
          sessionSlices: writeSessionSlice(s.sessionSlices, targetSessionId, { ...slice, error }),
        };
      });
    },

    loadHistoryIntoSession: (targetSessionId, messages) => {
      if (get().sessionId === targetSessionId) {
        get().loadHistoryMessages(targetSessionId, messages);
        return;
      }
      set((s) => {
        const slice = sessionSnapshots.get(targetSessionId) ?? createEmptySlice();
        const cleaned = cleanupOrphanHistory(messages);
        const isRunning = s.runningSessionIds.has(targetSessionId);
        const nextSlice: SessionSlice = {
          ...slice,
          messages: cleaned,
          historyLoading: false,
          streamingMessageId: null,
          streamState: INITIAL_STREAMING_STATE,
          ...(isRunning ? {} : { streaming: false, phase: IDLE_PHASE }),
          toolCallIndex: new Map(),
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
  };
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { INITIAL_STREAMING_STATE } from "@app/agent-rpc/stream/streaming-message";
import { IDLE_PHASE, phaseReducer } from "@app/agent-rpc/stream/agent-phase";
import {
  buildOptimisticBubble,
  cleanupOrphanHistory,
  discardStreamingBuffer,
  flushStreamingBuffer,
  nextMessageId,
} from "./buffer";
import {
  cancelledTurnSessionIds,
  clearAllSnapshotCaches,
  createEmptySlice,
  extractSlice,
  sessionSnapshots,
  touchSnapshotRecency,
  withSetValue,
  writeSessionSlice,
} from "./snapshots";
import type { SessionSlice, SessionStoreGetter, SessionStoreSetter, UiSessionActions } from "./types";

type ActiveActionKeys =
  | "bumpTasks"
  | "bumpArtifacts"
  | "setSession"
  | "migrateSession"
  | "loadHistoryMessages"
  | "setHistoryLoading"
  | "setStreaming"
  | "setPlanMode"
  | "setPlanProposal"
  | "updatePlanProposalStatus"
  | "dismissErrorMessage"
  | "applyPhaseEvent"
  | "setPlan"
  | "pushOptimisticUser"
  | "pushOptimisticUserContent"
  | "popOptimistic"
  | "appendUserRevision"
  | "setActiveRevision"
  | "setError"
  | "editAssistantMessage"
  | "reset"
  | "markPending"
  | "markResolved"
  | "isPending";

export function createActiveSessionActions(
  set: SessionStoreSetter,
  get: SessionStoreGetter,
): Pick<UiSessionActions, ActiveActionKeys> {
  return {
    bumpTasks: () => set((s) => ({ taskVersion: s.taskVersion + 1 })),

    bumpArtifacts: () => set((s) => ({ artifactVersion: s.artifactVersion + 1 })),

    dismissErrorMessage: (sessionId, messageId) => {
      if (!messageId) return;
      const key = `${sessionId ?? "active"}:${messageId}`;
      set((s) => ({
        dismissedErrorIds: withSetValue(s.dismissedErrorIds, key, true),
      }));
    },

    setSession: (id) => {
      flushStreamingBuffer(set);
      set((s) => {
        let nextSlices = s.sessionSlices;
        if (s.sessionId && s.sessionId !== id) {
          nextSlices = writeSessionSlice(nextSlices, s.sessionId, extractSlice(s), {
            activeSessionId: id,
            runningSessionIds: s.runningSessionIds,
            pendingSessionIds: s.pendingSessionIds,
          });
        }
        const restored = id ? sessionSnapshots.get(id) : undefined;
        if (id && restored) touchSnapshotRecency(id);
        const nextSlice = restored ?? createEmptySlice();
        const nextUnread = id ? withSetValue(s.unreadCompletedSessionIds, id, false) : s.unreadCompletedSessionIds;
        return {
          sessionId: id,
          ...nextSlice,
          sessionSlices: nextSlices,
          unreadCompletedSessionIds: nextUnread,
        };
      });
    },

    migrateSession: (oldId, newId) => {
      if (oldId === newId) return;
      flushStreamingBuffer(set);
      set((s) => {
        const existingNew = sessionSnapshots.get(newId) ?? s.sessionSlices[newId];
        const snap = sessionSnapshots.get(oldId) ?? s.sessionSlices[oldId];
        const mergeSlice = (incoming: SessionSlice): SessionSlice => {
          if (!existingNew || (existingNew.messages.length === 0 && !existingNew.streamingMessageId && !existingNew.streaming)) {
            return incoming;
          }
          const seenIds = new Set(incoming.messages.map((m) => m.id));
          const extraMessages = existingNew.messages.filter((m) => !seenIds.has(m.id));
          const mergedMessages = extraMessages.length > 0 ? [...incoming.messages, ...extraMessages] : existingNew.messages;
          return {
            ...incoming,
            streaming: existingNew.streaming || incoming.streaming,
            streamingMessageId: existingNew.streamingMessageId ?? incoming.streamingMessageId,
            streamState: existingNew.streamingMessageId ? existingNew.streamState : incoming.streamState,
            phase: existingNew.phase.kind !== "idle" ? existingNew.phase : incoming.phase,
            error: existingNew.error ?? incoming.error,
            messages: mergedMessages,
            toolCallIndex: existingNew.toolCallIndex.size > 0 ? existingNew.toolCallIndex : incoming.toolCallIndex,
          };
        };
        let nextSlices = s.sessionSlices;
        if (snap) {
          sessionSnapshots.delete(oldId);
          const rest = { ...nextSlices };
          delete rest[oldId];
          nextSlices = writeSessionSlice(rest, newId, mergeSlice(snap));
        } else if (s.sessionId === oldId) {
          const rest = { ...nextSlices };
          delete rest[oldId];
          nextSlices = writeSessionSlice(rest, newId, mergeSlice(extractSlice(s)));
        }
        let nextProposals = s.planProposals;
        if (Object.prototype.hasOwnProperty.call(nextProposals, oldId)) {
          const { [oldId]: movedProposal, ...restProposals } = nextProposals;
          nextProposals = { ...restProposals, [newId]: { ...movedProposal, sessionId: newId } };
        }
        let nextRunning = s.runningSessionIds;
        if (nextRunning.has(oldId)) {
          nextRunning = withSetValue(withSetValue(nextRunning, oldId, false), newId, true);
        }
        let nextUnread = s.unreadCompletedSessionIds;
        if (nextUnread.has(oldId)) {
          nextUnread = withSetValue(withSetValue(nextUnread, oldId, false), newId, true);
        }
        let nextErrored = s.erroredSessionIds;
        if (nextErrored.has(oldId)) {
          nextErrored = withSetValue(withSetValue(nextErrored, oldId, false), newId, true);
        }
        if (s.sessionId !== oldId) {
          return {
            sessionSlices: nextSlices,
            planProposals: nextProposals,
            runningSessionIds: nextRunning,
            unreadCompletedSessionIds: nextUnread,
            erroredSessionIds: nextErrored,
          };
        }
        return {
          sessionId: newId,
          sessionSlices: nextSlices,
          planProposals: nextProposals,
          runningSessionIds: nextRunning,
          unreadCompletedSessionIds: nextUnread,
          erroredSessionIds: nextErrored,
        };
      });
    },

    loadHistoryMessages: (forSessionId, messages) => {
      if (get().sessionId !== forSessionId) {
        get().loadHistoryIntoSession(forSessionId, messages);
        return;
      }
      discardStreamingBuffer();
      set((s) => {
        if (s.sessionId !== forSessionId) return s;
        const cleaned = cleanupOrphanHistory(messages);
        const attachmentSources = [
          ...(s.optimisticBubble ? [s.optimisticBubble] : []),
          ...s.messages,
        ];
        const merged = cleaned.map((message) => {
          if (message.role !== "user") return message;
          const messageText = message.parts.filter((part) => part.kind === "text").map((part) => part.text).join("\n");
          if (!messageText || message.parts.some((part) => part.kind === "file")) return message;
          const source = attachmentSources.find((candidate) => candidate.role === "user" &&
            candidate.parts.filter((part) => part.kind === "text").map((part) => part.text).join("\n") === messageText);
          if (!source) return message;
          const files = source.parts.filter((part) => part.kind === "file");
          return files.length > 0 ? { ...message, parts: [...message.parts, ...files] } : message;
        });
        const liveLast = s.messages[s.messages.length - 1];
        const livePrev = s.messages.length >= 2 ? s.messages[s.messages.length - 2] : undefined;
        const mergedLast = merged[merged.length - 1];
        let finalMessages = merged;
        if (
          liveLast?.role === "assistant" &&
          liveLast.error &&
          mergedLast?.role === "user" &&
          livePrev?.role === "user"
        ) {
          const liveUserText = livePrev.parts.filter((part) => part.kind === "text").map((part) => part.text).join("\n");
          const mergedUserText = mergedLast.parts.filter((part) => part.kind === "text").map((part) => part.text).join("\n");
          if (liveUserText === mergedUserText) {
            finalMessages = [...merged, liveLast];
          }
        }
        const finalLast = finalMessages[finalMessages.length - 1];
        const hasInlineTurnError = Boolean(finalLast?.role === "assistant" && finalLast.error);
        const isRunningSession = s.runningSessionIds.has(forSessionId);
        return {
          messages: finalMessages,
          error: hasInlineTurnError ? null : s.error,
          historyLoading: false,
          streamingMessageId: null,
          streamState: INITIAL_STREAMING_STATE,
          ...(isRunningSession ? {} : { streaming: false, phase: IDLE_PHASE }),
          toolCallIndex: new Map(),
        };
      });
    },

    setHistoryLoading: (forSessionId, loading) => {
      set((s) => {
        if (s.sessionId === forSessionId) return { historyLoading: loading };
        const existing = sessionSnapshots.get(forSessionId) ?? s.sessionSlices[forSessionId];
        if (!existing && !loading) return s;
        const base = existing ?? createEmptySlice();
        return {
          sessionSlices: writeSessionSlice(s.sessionSlices, forSessionId, { ...base, historyLoading: loading }),
        };
      });
    },

    setStreaming: (streaming) =>
      set((s) => {
        if (streaming && s.sessionId) cancelledTurnSessionIds.delete(s.sessionId);
        return {
          streaming,
          phase: streaming ? (s.phase.kind === "idle" ? { kind: "working" } : s.phase) : IDLE_PHASE,
          runningSessionIds: s.sessionId
            ? withSetValue(s.runningSessionIds, s.sessionId, streaming)
            : s.runningSessionIds,
          erroredSessionIds: streaming && s.sessionId
            ? withSetValue(s.erroredSessionIds, s.sessionId, false)
            : s.erroredSessionIds,
        };
      }),

    setPlanMode: (planMode) => set({ planMode }),

    setPlanProposal: (sessionId, proposal) =>
      set((s) => {
        if (!sessionId) return s;
        const next = { ...s.planProposals };
        if (!proposal) delete next[sessionId];
        else next[sessionId] = proposal;
        return { planProposals: next };
      }),

    updatePlanProposalStatus: (sessionId, status) =>
      set((s) => {
        const existing = s.planProposals[sessionId];
        if (!existing) return s;
        return {
          planProposals: {
            ...s.planProposals,
            [sessionId]: { ...existing, status, updatedAt: Date.now() },
          },
        };
      }),

    applyPhaseEvent: (event) => {
      set((s) => {
        const next = phaseReducer(s.phase, event);
        if (next === s.phase) return s;
        return { phase: next, streaming: next.kind !== "idle" };
      });
    },

    setPlan: (plan) => set({ plan: plan ? structuredClone(plan) : null }),

    pushOptimisticUser: (text) => {
      const id = nextMessageId();
      const bubble = {
        id,
        role: "user" as const,
        parts: [{ kind: "text" as const, text }],
        complete: true,
        createdAt: Date.now(),
      };
      set((s) => {
        if (s.sessionId) cancelledTurnSessionIds.delete(s.sessionId);
        return {
          optimisticBubble: bubble,
          messages: [...s.messages, bubble],
        };
      });
      return id;
    },

    pushOptimisticUserContent: (content) => {
      const bubble = buildOptimisticBubble(content);
      set((s) => {
        if (s.sessionId) cancelledTurnSessionIds.delete(s.sessionId);
        return {
          optimisticBubble: bubble,
          messages: [...s.messages, bubble],
        };
      });
      return bubble.id;
    },

    popOptimistic: () =>
      set((s) => {
        const bubble = s.optimisticBubble;
        if (!bubble) return { optimisticBubble: null };
        return {
          optimisticBubble: null,
          messages: s.messages.filter((m) => m.id !== bubble.id),
          toolCallIndex: new Map(),
        };
      }),

    appendUserRevision: (messageId, text) => {
      set((s) => {
        const idx = s.messages.findIndex((m) => m.id === messageId);
        if (idx < 0) return s;
        const target = s.messages[idx];
        if (target.role !== "user") return s;
        const seeded = target.revisions ?? [
          target.parts.filter((p) => p.kind === "text").map((p) => p.text).join("\n"),
        ];
        const revisions = seeded.slice();
        const last = revisions[revisions.length - 1];
        if (last === text) {
          return {
            messages: s.messages.map((m, i) =>
              i === idx ? { ...m, revisions, activeRevision: revisions.length } : m,
            ),
          };
        }
        revisions.push(text);
        const next = s.messages.slice();
        next[idx] = { ...target, revisions, activeRevision: revisions.length };
        return { messages: next };
      });
    },

    setActiveRevision: (messageId, idx1) => {
      set((s) => {
        const idx = s.messages.findIndex((m) => m.id === messageId);
        if (idx < 0) return s;
        const target = s.messages[idx];
        if (target.role !== "user") return s;
        const total = target.revisions?.length ?? 0;
        if (total === 0) return s;
        const clamped = Math.min(Math.max(1, idx1 | 0), total);
        const next = s.messages.slice();
        next[idx] = { ...target, activeRevision: clamped };
        return { messages: next };
      });
    },

    setError: (error) => set({ error }),

    editAssistantMessage: (messageId, newMarkdown) => {
      set((s) => {
        const idx = s.messages.findIndex((m) => m.id === messageId);
        if (idx < 0) return s;
        const target = s.messages[idx];
        if (target.role !== "assistant") return s;
        const preserved = target.parts.filter((p) => p.kind !== "text");
        const next = s.messages.slice();
        next[idx] = {
          ...target,
          parts: [...preserved, { kind: "text", text: newMarkdown }],
        };
        return { messages: next };
      });
    },

    reset: () => {
      discardStreamingBuffer();
      clearAllSnapshotCaches();
      set({
        sessionId: null,
        streaming: false,
        planMode: false,
        optimisticBubble: null,
        error: null,
        historyLoading: false,
        messages: [],
        streamingMessageId: null,
        plan: null,
        streamState: INITIAL_STREAMING_STATE,
        phase: IDLE_PHASE,
        pendingSessionIds: new Set<string>() as ReadonlySet<string>,
        runningSessionIds: new Set<string>() as ReadonlySet<string>,
        unreadCompletedSessionIds: new Set<string>() as ReadonlySet<string>,
        erroredSessionIds: new Set<string>() as ReadonlySet<string>,
        toolCallIndex: new Map(),
        sessionSlices: {},
      });
    },

    markPending: (pendingId) => {
      set((s) => {
        if (s.pendingSessionIds.has(pendingId)) return s;
        const next = new Set(s.pendingSessionIds);
        next.add(pendingId);
        return { pendingSessionIds: next };
      });
    },

    markResolved: (pendingId, realId) => {
      set((s) => {
        if (!s.pendingSessionIds.has(pendingId)) return s;
        const next = new Set(s.pendingSessionIds);
        next.delete(pendingId);
        if (realId && realId !== pendingId && s.sessionId === pendingId) {
          return { pendingSessionIds: next, sessionId: realId };
        }
        return { pendingSessionIds: next };
      });
    },

    isPending: (id) => get().pendingSessionIds.has(id),
  };
}

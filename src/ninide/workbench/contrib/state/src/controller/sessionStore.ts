/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { create } from "zustand";
import type { Plan, ToolCallContent } from "@ninide/shared-types";
import {
  INITIAL_STREAMING_STATE,
  streamReducer,
  deltaFromTextChunk,
  deltaFromThoughtChunk,
  appendPartFromToolCall,
  updatePartFromToolCallDelta,
  type StreamingState,
  type StreamAction,
} from "@ninide/agent-rpc/stream/streaming-message";
import { IDLE_PHASE, phaseReducer, type AgentPhase, type AgentPhaseEvent } from "@ninide/agent-rpc/stream/agent-phase";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  parts: MessagePart[];
   
  complete: boolean;

  error?: MessageError;

  revisions?: string[];

  activeRevision?: number;

  createdAt?: number;

  completedAt?: number;

  modelId?: string;

  outputTokens?: number;

  inputTokens?: number;
}

export interface MessageError {
   
  message: string;
   
  code?: string;
}
export type MessagePart =
  | { kind: "text"; text: string }
  | { kind: "thought"; text: string; complete?: boolean }
  | { kind: "file"; name: string; mediaType: string; data: string }
  | { kind: "tool_call"; toolCall: ToolCallView };

export type UserContentPart =
  | { type: "text"; text: string }
  | { type: "image"; mediaType: string; data: string; name?: string }
  | { type: "file"; mediaType: string; data: string; name?: string };

export interface ToolCallView {
  toolCallId: string;
  title: string;
  kind: string;
  status: "in_progress" | "completed" | "failed";
  content: ToolCallContent[];
  rawInput?: unknown;

  partial?: boolean;

  partialResult?: unknown;

  startedAt?: number;

  completedAt?: number;
}

interface UiSessionState {
  sessionId: string | null;
  streaming: boolean;
  planMode: boolean;
  optimisticBubble: ChatMessage | null;
  error: string | null;
  historyLoading: boolean;

  messages: ChatMessage[];
  streamingMessageId: string | null;

  plan: Plan | null;

  streamState: StreamingState;

  phase: AgentPhase;

  toolCallIndex: Map<string, { messageIdx: number; partIdx: number }>;

  pendingSessionIds: ReadonlySet<string>;

  runningSessionIds: ReadonlySet<string>;

  unreadCompletedSessionIds: ReadonlySet<string>;

  erroredSessionIds: ReadonlySet<string>;

  taskVersion: number;

  artifactVersion: number;
}
interface UiSessionActions {
  setSession: (id: string | null) => void;

  migrateSession: (oldId: string, newId: string) => void;

  loadHistoryMessages: (forSessionId: string, messages: ChatMessage[]) => void;
  setHistoryLoading: (forSessionId: string, loading: boolean) => void;
  setStreaming: (streaming: boolean) => void;
  setPlanMode: (enabled: boolean) => void;

  pushOptimisticUser: (text: string) => string;
   
  pushOptimisticUserContent: (content: UserContentPart[]) => string;
   
  popOptimistic: () => void;

  appendUserRevision: (messageId: string, text: string) => void;

  setActiveRevision: (messageId: string, idx: number) => void;

  editAssistantMessage: (messageId: string, newMarkdown: string) => void;
  setError: (e: string | null) => void;

  beginStreamingMessage: () => string;

  appendStreamingDelta: (delta: string, kind?: "text" | "thought") => void;

  reconcileStreamingText: (blockText: string) => void;

  completeStreamingThoughts: () => void;

  bumpTasks: () => void;

  bumpArtifacts: () => void;

  finishStreamingMessage: (meta?: { modelId?: string; outputTokens?: number; inputTokens?: number }) => void;

  abandonStreamingMessage: (reason: string, error?: MessageError) => void;

  setPlan: (plan: Plan | null) => void;

  reset: () => void;

  markPending: (pendingId: string) => void;

  markResolved: (pendingId: string, realId?: string | null) => void;

  isPending: (id: string) => boolean;

  applyStreamAction: (action: StreamAction) => void;

  streamingMessage: () => ChatMessage | null;

  applyPhaseEvent: (event: AgentPhaseEvent) => void;

  applyBackgroundDelta: (sessionId: string, delta: string, kind?: "text" | "thought") => void;

  reconcileBackgroundText: (sessionId: string, blockText: string) => void;

  completeBackgroundThoughts: (sessionId: string) => void;

  applyBackgroundUsage: (
    sessionId: string,
    usage: { inputTokens?: number; outputTokens?: number },
  ) => void;

  applyBackgroundToolCall: (sessionId: string, tc: ToolCallView) => void;

  finishBackgroundStreaming: (
    sessionId: string,
    meta?: { modelId?: string; outputTokens?: number; inputTokens?: number },
  ) => void;

  abandonBackgroundStreaming: (sessionId: string, reason: string, error?: MessageError) => void;

  hasSessionSnapshot: (sessionId: string) => boolean;
}

let seq = 0;
const nextId = () => `m${Date.now()}_${seq++}`;

let pendingDelta = "";
let deltaRafId: number | null = null;
 
let deltaTimeoutId: ReturnType<typeof setTimeout> | null = null;

type StreamingDeltaKind = "text" | "thought";
let pendingDeltaKind: StreamingDeltaKind = "text";

const TEXT_DELTA_THROTTLE_MS = 32;
const THOUGHT_DELTA_THROTTLE_MS = 64;

function scheduleDeltaFlush(kind: StreamingDeltaKind = pendingDeltaKind): number {
  const delayMs = kind === "thought" ? THOUGHT_DELTA_THROTTLE_MS : TEXT_DELTA_THROTTLE_MS;
  deltaTimeoutId = setTimeout(() => {
    deltaTimeoutId = null;
    if (typeof requestAnimationFrame === "function") {
      deltaRafId = requestAnimationFrame(() => {
        clearDeltaSchedulers();
        flushStreamingBuffer();
      });
    } else {
      clearDeltaSchedulers();
      flushStreamingBuffer();
    }
  }, delayMs);
  return -1;
}

function clearDeltaSchedulers(): void {
  if (deltaTimeoutId !== null) {
    clearTimeout(deltaTimeoutId);
    deltaTimeoutId = null;
  }
  if (deltaRafId !== null) {
    if (deltaRafId !== -1 && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(deltaRafId);
    }
    deltaRafId = null;
  }
}

function mergeStreamingDelta(text: string, kind: StreamingDeltaKind = "text") {
  useSessionStore.setState((s) => {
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

function flushStreamingBuffer() {
  clearDeltaSchedulers();
  const text = pendingDelta;
  const kind = pendingDeltaKind;
  pendingDelta = "";
  if (text) mergeStreamingDelta(text, kind);
}

function findFinalisableAssistant(state: UiSessionState): ChatMessage | null {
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

function discardStreamingBuffer() {
  clearDeltaSchedulers();
  pendingDelta = "";

  pendingDeltaKind = "text";
}

function cleanupOrphanHistory(messages: ChatMessage[]): ChatMessage[] {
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

type SessionSlice = Pick<
  UiSessionState,
  | "streaming"
  | "planMode"
  | "optimisticBubble"
  | "error"
  | "historyLoading"
  | "messages"
  | "streamingMessageId"
  | "plan"
  | "streamState"
  | "phase"
  | "toolCallIndex"
>;

const sessionSnapshots = new Map<string, SessionSlice>();

function createEmptySlice(): SessionSlice {
  return {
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
    toolCallIndex: new Map<string, { messageIdx: number; partIdx: number }>(),
  };
}

function extractSlice(s: UiSessionState): SessionSlice {
  return {
    streaming: s.streaming,
    planMode: s.planMode,
    optimisticBubble: s.optimisticBubble,
    error: s.error,
    historyLoading: s.historyLoading,
    messages: s.messages,
    streamingMessageId: s.streamingMessageId,
    plan: s.plan,
    streamState: s.streamState,
    phase: s.phase,
    toolCallIndex: s.toolCallIndex,
  };
}

function withSetValue(setValue: ReadonlySet<string>, id: string, present: boolean): ReadonlySet<string> {
  const has = setValue.has(id);
  if (has === present) return setValue;
  const next = new Set(setValue);
  if (present) next.add(id);
  else next.delete(id);
  return next;
}

function finalizeIdleStreamPatch(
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

export const useSessionStore = create<UiSessionState & UiSessionActions>((set, get) => ({
  sessionId: null,
  ...createEmptySlice(),

  pendingSessionIds: new Set<string>() as ReadonlySet<string>,

  runningSessionIds: new Set<string>() as ReadonlySet<string>,

  unreadCompletedSessionIds: new Set<string>() as ReadonlySet<string>,

  erroredSessionIds: new Set<string>() as ReadonlySet<string>,

  taskVersion: 0,

  artifactVersion: 0,

  bumpTasks: () => set((s) => ({ taskVersion: s.taskVersion + 1 })),

  bumpArtifacts: () => set((s) => ({ artifactVersion: s.artifactVersion + 1 })),

  setSession: (id) => {
    flushStreamingBuffer();
    set((s) => {
      if (s.sessionId && s.sessionId !== id) {
        sessionSnapshots.set(s.sessionId, extractSlice(s));
      }
      const restored = id ? sessionSnapshots.get(id) : undefined;
      const nextSlice = restored ?? createEmptySlice();
      const nextUnread = id ? withSetValue(s.unreadCompletedSessionIds, id, false) : s.unreadCompletedSessionIds;
      return {
        sessionId: id,
        ...nextSlice,
        unreadCompletedSessionIds: nextUnread,
      };
    });
  },
  migrateSession: (oldId, newId) => {
    if (oldId === newId) return;

    flushStreamingBuffer();
    set((s) => {
      const snap = sessionSnapshots.get(oldId);
      if (snap) {
        sessionSnapshots.delete(oldId);
        sessionSnapshots.set(newId, snap);
      }
      let nextRunning = s.runningSessionIds;
      if (nextRunning.has(oldId)) {
        nextRunning = withSetValue(withSetValue(nextRunning, oldId, false), newId, true);
      }
      let nextUnread = s.unreadCompletedSessionIds;
      if (nextUnread.has(oldId)) {
        nextUnread = withSetValue(withSetValue(nextUnread, oldId, false), newId, true);
      }
      if (s.sessionId !== oldId) {
        return { runningSessionIds: nextRunning, unreadCompletedSessionIds: nextUnread };
      }
      return {
        sessionId: newId,
        runningSessionIds: nextRunning,
        unreadCompletedSessionIds: nextUnread,
      };
    });
  },

  loadHistoryMessages: (forSessionId, messages) => {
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
    set((s) => s.sessionId === forSessionId ? { historyLoading: loading } : s);
  },

  setStreaming: (streaming) =>
    set((s) => ({
      streaming,
      phase: streaming ? (s.phase.kind === "idle" ? { kind: "working" } : s.phase) : IDLE_PHASE,
      runningSessionIds: s.sessionId
        ? withSetValue(s.runningSessionIds, s.sessionId, streaming)
        : s.runningSessionIds,
      erroredSessionIds: streaming && s.sessionId
        ? withSetValue(s.erroredSessionIds, s.sessionId, false)
        : s.erroredSessionIds,
    })),
  setPlanMode: (planMode) => set({ planMode }),

  applyPhaseEvent: (event) => {
    set((s) => {
      const next = phaseReducer(s.phase, event);
      if (next === s.phase) return s;
      return { phase: next, streaming: next.kind !== "idle" };
    });
  },

  setPlan: (plan) => set({ plan: plan ? structuredClone(plan) : null }),

  pushOptimisticUser: (text) => {
    const id = nextId();
    const bubble = {
      id,
      role: "user" as const,
      parts: [{ kind: "text" as const, text }],
      complete: true,

      createdAt: Date.now(),
    };
    set((s) => ({
      optimisticBubble: bubble,
      messages: [...s.messages, bubble],
    }));
    return id;
  },

  pushOptimisticUserContent: (content) => {
    const id = nextId();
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

    const bubble: ChatMessage = { id, role: "user", parts, complete: true, createdAt: Date.now() };
    set((s) => ({
      optimisticBubble: bubble,
      messages: [...s.messages, bubble],
    }));
    return id;
  },

  popOptimistic: () => set((s) => {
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

      const seeded = target.revisions ?? (() => {
        const original = target.parts
          .filter((p) => p.kind === "text")
          .map((p) => p.text)
          .join("\n");
        return [original];
      })();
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

  beginStreamingMessage: () => {
     
    discardStreamingBuffer();
    const id = nextId();
    set((s) => ({
      messages: [...s.messages, { id, role: "assistant", parts: [], complete: false, createdAt: Date.now() }],
      streamingMessageId: id,

      streamState: streamReducer(s.streamState, { type: "start", id }),
    }));
    return id;
  },

  appendStreamingDelta: (delta, kind = "text") => {
    if (!useSessionStore.getState().streamingMessageId) return;

    if (kind !== pendingDeltaKind) {
      flushStreamingBuffer();
      pendingDeltaKind = kind;
    }
    pendingDelta += delta;
    if (deltaRafId !== null) return;
    deltaRafId = scheduleDeltaFlush();
  },

  reconcileStreamingText: (blockText) => {
    if (!blockText) return;
    flushStreamingBuffer();
    if (!useSessionStore.getState().streamingMessageId) {
      useSessionStore.getState().beginStreamingMessage();
    }
    const s = useSessionStore.getState();
    const target = s.messages.find((m) => m.id === s.streamingMessageId);
    if (!target) return;
    const tail = target.parts[target.parts.length - 1];
    if (!tail || tail.kind !== "text") {
      mergeStreamingDelta(blockText, "text");
      return;
    }
    if (tail.text === blockText) return;
    if (blockText.startsWith(tail.text)) {
      const missing = blockText.slice(tail.text.length);
      if (missing) mergeStreamingDelta(missing, "text");
      return;
    }
    if (!tail.text.includes(blockText) && blockText.length >= tail.text.length) {
      set((cur) => ({
        messages: cur.messages.map((m) =>
          m.id !== target.id
            ? m
            : {
                ...m,
                parts: m.parts.slice(0, -1).concat({ kind: "text", text: blockText }),
              },
        ),
      }));
    }
  },

  completeStreamingThoughts: () => {
    flushStreamingBuffer();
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
     
    flushStreamingBuffer();
    set((s) => {
      const target = findFinalisableAssistant(s);
      if (!target) {
        return finalizeIdleStreamPatch(s);
      }

      const completedAt = Date.now();

      const extra: { modelId?: string; outputTokens?: number; inputTokens?: number } = {};
      if (meta?.modelId) extra.modelId = meta.modelId;
      if (typeof meta?.outputTokens === "number" && meta.outputTokens > 0) {
        extra.outputTokens = meta.outputTokens;
      }
       
      if (typeof meta?.inputTokens === "number" && meta.inputTokens > 0) {
        extra.inputTokens = meta.inputTokens;
      }
      return {
        messages: s.messages.map((m) =>
          m.id === target.id
            ? {
                ...m,
                parts: m.parts.map((part) =>
                  part.kind === "tool_call" && part.toolCall.status === "in_progress"
                    ? {
                        ...part,
                        toolCall: {
                          ...part.toolCall,
                          status: "completed",
                          partial: false,
                          completedAt: part.toolCall.completedAt ?? completedAt,
                        },
                      }
                    : part,
                ),
                complete: true,
                completedAt,
                ...extra,
              }
            : m,
        ),
        ...finalizeIdleStreamPatch(s),
      };
    });
  },

  abandonStreamingMessage: (reason, error) => {

    flushStreamingBuffer();
    set((s) => {
      const target = findFinalisableAssistant(s);
      if (!target) {
        if (!error) {
          return finalizeIdleStreamPatch(s);
        }
        const now = Date.now();
        const last = s.messages[s.messages.length - 1];
        if (last?.role === "assistant" && last.error) {
          return {
            messages: s.messages.map((m, idx) =>
              idx === s.messages.length - 1
                ? { ...m, complete: true, completedAt: now, error }
                : m,
            ),
            error: null,
            ...finalizeIdleStreamPatch(s),
          };
        }
        const errorMessage: ChatMessage = {
          id: nextId(),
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

      const parts =
        target.parts.length > 0
          ? target.parts
          : error
            ? []
            : [{ kind: "text" as const, text: `(Interrupted: ${reason})` }];
      const nextError =
        error ?? (target.error?.message ? target.error : undefined);

      const completedAt = Date.now();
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

  reset: () => {
    discardStreamingBuffer();
    sessionSnapshots.clear();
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
    });
  },

  applyBackgroundDelta: (sessionId, delta, kind = "text") => {
    if (!delta) return;
    set((s) => {
      const slice = sessionSnapshots.get(sessionId) ?? createEmptySlice();
      let msgId = slice.streamingMessageId;
      let messages = slice.messages;
      if (!msgId) {
        msgId = nextId();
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
      sessionSnapshots.set(sessionId, {
        ...slice,
        streaming: true,
        streamingMessageId: msgId,
        messages,
        phase: { kind: kind === "thought" ? "thinking" : "explaining" },
      });
      return {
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
        msgId = nextId();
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
          const last = target.parts[target.parts.length - 1];
          if (!last || last.kind !== "text") {
            messages[idx] = { ...target, parts: target.parts.concat({ kind: "text", text: blockText }) };
          } else if (last.text !== blockText) {
            const nextText = blockText.startsWith(last.text)
              ? blockText
              : !last.text.includes(blockText) && blockText.length >= last.text.length
                ? blockText
                : last.text;
            if (nextText !== last.text) {
              messages[idx] = { ...target, parts: target.parts.slice(0, -1).concat({ kind: "text", text: nextText }) };
            }
          }
        }
      }
      sessionSnapshots.set(sessionId, {
        ...slice,
        streaming: true,
        streamingMessageId: msgId,
        messages,
        phase: { kind: "explaining" },
      });
      return {
        runningSessionIds: withSetValue(s.runningSessionIds, sessionId, true),
      };
    });
  },

  completeBackgroundThoughts: (sessionId) => {
    set(() => {
      const slice = sessionSnapshots.get(sessionId);
      if (!slice || slice.phase.kind !== "thinking") return {};
      sessionSnapshots.set(sessionId, {
        ...slice,
        phase: { kind: "working" },
      });
      return {};
    });
  },

  applyBackgroundUsage: (sessionId, usage) => {
    set(() => {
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
      sessionSnapshots.set(sessionId, { ...slice, messages });
      return {};
    });
  },

  applyBackgroundToolCall: (sessionId, tc) => {
    set((s) => {
      const slice = sessionSnapshots.get(sessionId) ?? createEmptySlice();
      let msgId = slice.streamingMessageId;
      let messages = slice.messages.slice();
      if (!msgId) {
        msgId = nextId();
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
          update?: { partial?: boolean; partialResult?: unknown; rawInput?: unknown };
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
          newParts[existingPartIdx] = {
            kind: "tool_call",
            toolCall: {
              ...prevTc,
              title: tc.title || prevTc.title,
              kind: tc.kind || prevTc.kind,
              status: prevTc.status !== "in_progress" ? prevTc.status : nextStatus,
              content: nextContent,
              ...(hasRawInput ? { rawInput: nextRawInput } : {}),
              ...(isPartial !== undefined ? { partial: isPartial } : {}),
              ...(partialResult !== undefined ? { partialResult } : {}),
              ...(isTerminal ? { completedAt: Date.now(), partial: false } : {}),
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
              startedAt: tc.startedAt ?? Date.now(),
            },
          });
        }
        messages[idx] = { ...target, parts: newParts };
      }
      sessionSnapshots.set(sessionId, {
        ...slice,
        streaming: true,
        streamingMessageId: msgId,
        messages,
        phase: { kind: "working" },
      });
      return {
        runningSessionIds: withSetValue(s.runningSessionIds, sessionId, true),
      };
    });
  },

  finishBackgroundStreaming: (sessionId, meta) => {
    set((s) => {
      const slice = sessionSnapshots.get(sessionId);
      if (slice) {
        const msgId = slice.streamingMessageId;
        const completedAt = Date.now();
        const messages = msgId
          ? slice.messages.map((m) =>
              m.id === msgId
                ? {
                    ...m,
                    complete: true,
                    completedAt,
                    ...(meta?.modelId ? { modelId: meta.modelId } : {}),
                    ...(meta?.outputTokens !== undefined ? { outputTokens: meta.outputTokens } : {}),
                    ...(meta?.inputTokens !== undefined ? { inputTokens: meta.inputTokens } : {}),
                  }
                : m,
            )
          : slice.messages;
        sessionSnapshots.set(sessionId, {
          ...slice,
          streaming: false,
          streamingMessageId: null,
          phase: IDLE_PHASE,
          messages,
        });
      }
      return {
        runningSessionIds: withSetValue(s.runningSessionIds, sessionId, false),
        unreadCompletedSessionIds: withSetValue(s.unreadCompletedSessionIds, sessionId, true),
        erroredSessionIds: withSetValue(s.erroredSessionIds, sessionId, false),
      };
    });
  },

  abandonBackgroundStreaming: (sessionId, reason, error) => {
    set((s) => {
      const slice = sessionSnapshots.get(sessionId);
      if (slice) {
        const msgId = slice.streamingMessageId;
        const completedAt = Date.now();
        const messages = msgId
          ? slice.messages.map((m) => {
              if (m.id !== msgId) return m;
              const parts =
                m.parts.length > 0
                  ? m.parts
                  : [{ kind: "text" as const, text: `(Interrupted: ${reason})` }];
              return {
                ...m,
                parts,
                complete: true,
                completedAt,
                ...(error ? { error } : {}),
              };
            })
          : slice.messages;
        sessionSnapshots.set(sessionId, {
          ...slice,
          streaming: false,
          streamingMessageId: null,
          phase: IDLE_PHASE,
          messages,
        });
      }
      return {
        runningSessionIds: withSetValue(s.runningSessionIds, sessionId, false),
        unreadCompletedSessionIds: withSetValue(s.unreadCompletedSessionIds, sessionId, true),
        erroredSessionIds: withSetValue(s.erroredSessionIds, sessionId, true),
      };
    });
  },

  hasSessionSnapshot: (sessionId) => sessionSnapshots.has(sessionId),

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
        return {
          pendingSessionIds: next,
          sessionId: realId,
        };
      }
      return { pendingSessionIds: next };
    });
  },

  isPending: (id) => get().pendingSessionIds.has(id),

  applyStreamAction: (action) => {
    set((s) => ({ streamState: streamReducer(s.streamState, action) }));
  },

  streamingMessage: (): ChatMessage | null => {
    const state = useSessionStore.getState();
    const streaming = state.streamState.message;
    if (!streaming) return null;
    const parts: ChatMessage["parts"] = streaming.parts.map((p: { kind: string; text?: string; toolCallId?: string; title?: string; toolKind?: string; status?: ToolCallView["status"]; content?: ToolCallContent[]; rawInput?: unknown; partial?: boolean }) => {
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
}));

export function registerForeignUpdateListener(
  _sessionId: string,
  _onUpdate: (update: unknown) => void,
): () => void {
  return () => {
     
  };
}

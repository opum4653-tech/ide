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
  | { kind: "thought"; text: string }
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
    const last = target.parts[target.parts.length - 1];

    const newParts =
      last && last.kind === kind
        ? target.parts.slice(0, -1).concat({ kind, text: last.text + text })
        : target.parts.concat({ kind, text });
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

export const useSessionStore = create<UiSessionState & UiSessionActions>((set, get) => ({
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

  toolCallIndex: new Map<string, { messageIdx: number; partIdx: number }>(),

  setSession: (id) => {
    discardStreamingBuffer();
    set({ sessionId: id, error: null, historyLoading: false, messages: [], streamingMessageId: null, plan: null, streamState: INITIAL_STREAMING_STATE, phase: IDLE_PHASE, toolCallIndex: new Map() });
  },
  migrateSession: (oldId, newId) => {
    if (oldId === newId) return;

    flushStreamingBuffer();
    set((s) => {
      if (s.sessionId !== oldId) return s;
      return { sessionId: newId };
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
      return {
        messages: finalMessages,
        error: hasInlineTurnError ? null : s.error,
        historyLoading: false,
        streamingMessageId: null,
        streamState: INITIAL_STREAMING_STATE,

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

  finishStreamingMessage: (meta) => {
     
    flushStreamingBuffer();
    set((s) => {
      const target = findFinalisableAssistant(s);
      if (!target) {

        return {
          streamingMessageId: null,
          streamState: streamReducer(s.streamState, { type: "end" }),
        };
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
        streamingMessageId: null,
        phase: IDLE_PHASE,
        streamState: streamReducer(s.streamState, { type: "end" }),
      };
    });
  },

  abandonStreamingMessage: (reason, error) => {

    flushStreamingBuffer();
    set((s) => {
      const target = findFinalisableAssistant(s);
      if (!target) {
        if (!error) {
          return {
            streamingMessageId: null,
            streamState: streamReducer(s.streamState, { type: "end" }),
          };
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
            streamingMessageId: null,
            streamState: streamReducer(s.streamState, { type: "end" }),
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
          streamingMessageId: null,
          phase: IDLE_PHASE,
          streamState: streamReducer(s.streamState, { type: "end" }),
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
        streamingMessageId: null,
        phase: IDLE_PHASE,
        streamState: streamReducer(s.streamState, { type: "end" }),
      };
    });
  },

  reset: () => {
    discardStreamingBuffer();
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
      toolCallIndex: new Map(),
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

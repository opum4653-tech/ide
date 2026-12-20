/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Plan, ToolCallContent } from "@app/shared-types";
import type { CriticGateVerdict } from "@app/platform-agent/common";
import type { StreamingState, StreamAction } from "@app/agent-rpc/stream/streaming-message";
import type { AgentPhase, AgentPhaseEvent } from "@app/agent-rpc/stream/agent-phase";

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
  durationMs?: number;
  modelId?: string;
  outputTokens?: number;
  inputTokens?: number;
  criticVerdict?: CriticGateVerdict;
  activeFocus?: string;
  compactionNotice?: { tokensBefore?: number; tokensAfter?: number; reason?: string };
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
  durationMs?: number;
}

export type PlanProposalStatus = "awaiting_approval" | "approved" | "revision_requested" | "rejected";

export interface PlanProposal {
  planId: string;
  sessionId: string;
  title: string;
  markdown: string;
  planFilePath?: string;
  affectedFiles: string[];
  steps: Array<{ content: string; status: "pending" | "in_progress" | "completed" }>;
  status: PlanProposalStatus;
  updatedAt: number;
}

export interface UiSessionState {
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
  planProposals: Record<string, PlanProposal>;
  dismissedErrorIds: ReadonlySet<string>;
  sessionSlices: Record<string, SessionSlice>;
}

export type SessionSlice = Pick<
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

export interface UiSessionActions {
  setSession: (id: string | null) => void;
  migrateSession: (oldId: string, newId: string) => void;
  loadHistoryMessages: (forSessionId: string, messages: ChatMessage[]) => void;
  setHistoryLoading: (forSessionId: string, loading: boolean) => void;
  setStreaming: (streaming: boolean) => void;
  setPlanMode: (enabled: boolean) => void;
  setPlanProposal: (sessionId: string, proposal: PlanProposal | null) => void;
  updatePlanProposalStatus: (sessionId: string, status: PlanProposalStatus) => void;
  dismissErrorMessage: (sessionId: string | null, messageId: string) => void;
  pushOptimisticUser: (text: string) => string;
  pushOptimisticUserContent: (content: UserContentPart[]) => string;
  popOptimistic: () => void;
  appendUserRevision: (messageId: string, text: string) => void;
  setActiveRevision: (messageId: string, idx: number) => void;
  editAssistantMessage: (messageId: string, newMarkdown: string) => void;
  setError: (e: string | null) => void;
  beginStreamingMessage: () => string;
  armStreamingRetryReset: (targetSessionId?: string | null) => void;
  consumeStreamingRetryReset: (targetSessionId?: string | null) => void;
  resetStreamingAttemptForRetry: (targetSessionId?: string | null) => void;
  appendStreamingDelta: (delta: string, kind?: "text" | "thought") => void;
  reconcileStreamingText: (blockText: string) => void;
  reconcileStreamingThought: (blockText: string) => void;
  completeStreamingThoughts: () => void;
  bumpTasks: () => void;
  bumpArtifacts: () => void;
  finishStreamingMessage: (meta?: {
    modelId?: string;
    outputTokens?: number;
    inputTokens?: number;
    durationMs?: number;
  }) => void;
  attachCriticVerdict: (sessionId: string, verdict: CriticGateVerdict) => void;
  setLiveFocus: (sessionId: string, focus: string) => void;
  attachCompactionNotice: (sessionId: string, notice: { tokensBefore?: number; tokensAfter?: number; reason?: string }) => void;
  abandonStreamingMessage: (reason: string, error?: MessageError) => void;
  setPlan: (plan: Plan | null) => void;
  reset: () => void;
  markPending: (pendingId: string) => void;
  markResolved: (pendingId: string, realId?: string | null) => void;
  isPending: (id: string) => boolean;
  applyStreamAction: (action: StreamAction) => void;
  streamingMessage: () => ChatMessage | null;
  applyPhaseEvent: (event: AgentPhaseEvent) => void;
  applyBackgroundPhaseEvent: (sessionId: string, event: AgentPhaseEvent) => void;
  applyBackgroundDelta: (sessionId: string, delta: string, kind?: "text" | "thought") => void;
  reconcileBackgroundText: (sessionId: string, blockText: string) => void;
  reconcileBackgroundThought: (sessionId: string, blockText: string) => void;
  completeBackgroundThoughts: (sessionId: string) => void;
  applyBackgroundUsage: (
    sessionId: string,
    usage: { inputTokens?: number; outputTokens?: number },
  ) => void;
  applyBackgroundToolCall: (sessionId: string, tc: ToolCallView) => void;
  finishBackgroundStreaming: (
    sessionId: string,
    meta?: { modelId?: string; outputTokens?: number; inputTokens?: number; durationMs?: number },
  ) => void;
  abandonBackgroundStreaming: (sessionId: string, reason: string, error?: MessageError) => void;
  hasSessionSnapshot: (sessionId: string) => boolean;
  evictSessionSnapshot: (sessionId: string) => void;
  setPinnedSnapshotSessions: (sessionIds: readonly string[]) => void;
  pushOptimisticToSession: (sessionId: string, content: UserContentPart[], streaming?: boolean) => string;
  setSessionStreaming: (sessionId: string, streaming: boolean) => void;
  setSessionError: (sessionId: string, error: string | null) => void;
  loadHistoryIntoSession: (sessionId: string, messages: ChatMessage[]) => void;
}

export type SessionStoreSetter = (
  partial:
    | Partial<UiSessionState & UiSessionActions>
    | ((state: UiSessionState & UiSessionActions) => Partial<UiSessionState & UiSessionActions>),
) => void;

export type SessionStoreGetter = () => UiSessionState & UiSessionActions;

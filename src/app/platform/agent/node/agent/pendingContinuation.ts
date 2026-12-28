/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { LRUCache } from "lru-cache";

const turnCompletedSessions = new WeakSet<object>();
const lastAgentEndBySession = new WeakMap<object, { stopReason: string; errorMessage?: string; durationMs?: number }>();
const turnStartedAtBySession = new WeakMap<object, number>();
const lastAssistantDurationBySession = new WeakMap<object, number>();
const lastTextEndBySession = new WeakMap<object, string>();
const MAX_PENDING_CONTINUATION_SESSIONS = 256;
const pendingContinuationSessionIds = new LRUCache<string, true>({ max: MAX_PENDING_CONTINUATION_SESSIONS });
const promptRecoverySessionIds = new LRUCache<string, true>({ max: MAX_PENDING_CONTINUATION_SESSIONS });

/** Marks that the prompt layer owns transient retry/failover for this session. */
export function beginPromptRecovery(sessionId: string | undefined): void {
  if (sessionId) promptRecoverySessionIds.set(sessionId, true);
}

/** Clears the prompt recovery mark so terminal completion can be emitted. */
export function endPromptRecovery(sessionId: string | undefined): void {
  if (sessionId) promptRecoverySessionIds.delete(sessionId);
}

interface AgentEndEventLike {
  messages?: Array<{ role?: string; stopReason?: string; errorMessage?: string; durationMs?: number }>;
  message?: { stopReason?: string; errorMessage?: string; durationMs?: number };
}

/** Marks that a Brain follow-up/retry has been scheduled on agent_settled so UI stays streaming. */
export function markPendingBrainContinuation(sessionId: string): void {
  if (!sessionId) return;
  pendingContinuationSessionIds.set(sessionId, true);
}

/** Clears a pending Brain continuation mark when follow-up dispatch fails. */
export function clearPendingBrainContinuation(sessionId: string): void {
  if (!sessionId) return;
  pendingContinuationSessionIds.delete(sessionId);
}

/** Clears turn-completion markers when a new agent/turn/retry begins. */
export function resetTurnSettleState(session: object, clearCachedOutcome: boolean): void {
  turnCompletedSessions.delete(session);
  lastTextEndBySession.delete(session);
  if (clearCachedOutcome) {
    lastAgentEndBySession.delete(session);
    lastAssistantDurationBySession.delete(session);
    turnStartedAtBySession.set(session, Date.now());
  }
}

/** Tracks finalized `text_end` content so redundant `message_end` payloads are omitted. */
export function recordTextEndContent(session: object, text: string): void {
  if (text) lastTextEndBySession.set(session, text);
}

/**
 * Records assistant `durationMs` (when provided by the SDK) and returns `combinedText`
 * only if it was not already emitted verbatim by `text_end`.
 */
export function consumeMessageEndText(
  session: object,
  combinedText: string,
  durationMs?: number,
): string {
  if (typeof durationMs === "number" && Number.isFinite(durationMs) && durationMs > 0) {
    lastAssistantDurationBySession.set(session, durationMs);
  }
  const previousTextEnd = lastTextEndBySession.get(session);
  lastTextEndBySession.delete(session);
  if (!combinedText || previousTextEnd === combinedText) return "";
  return combinedText;
}

/** Extracts final assistant stopReason/errorMessage/durationMs from an agent_end/agent_settled payload. */
function extractOutcome(
  session: object,
  event: unknown,
  useCache: boolean,
): { stopReason: string; errorMessage?: string; durationMs?: number } {
  const ev = event as AgentEndEventLike;
  const lastArrayMsg = Array.isArray(ev.messages)
    ? [...ev.messages].reverse().find((m) => m && m.role === "assistant") ?? ev.messages[ev.messages.length - 1]
    : undefined;
  const msg = ev.message ?? lastArrayMsg;
  const cached = useCache ? lastAgentEndBySession.get(session) : undefined;
  const stopReason = typeof msg?.stopReason === "string" ? msg.stopReason : (cached?.stopReason ?? "end_turn");
  const errorMessage = typeof msg?.errorMessage === "string" ? msg.errorMessage : cached?.errorMessage;
  const rawDuration =
    typeof msg?.durationMs === "number" && Number.isFinite(msg.durationMs) && msg.durationMs > 0
      ? msg.durationMs
      : cached?.durationMs ?? lastAssistantDurationBySession.get(session);
  const startedAt = turnStartedAtBySession.get(session);
  const durationMs =
    rawDuration !== undefined
      ? rawDuration
      : typeof startedAt === "number"
        ? Math.max(0, Date.now() - startedAt)
        : undefined;
  return { stopReason, errorMessage, ...(durationMs && durationMs > 0 ? { durationMs } : {}) };
}

/** Caches the latest agent_end outcome until agent_settled runs after deferred continuations. */
export function recordAgentEndOutcome(session: object, event: unknown): void {
  lastAgentEndBySession.set(session, extractOutcome(session, event, false));
}

/**
 * Resolves whether agent_settled should finalize the turn in the UI, or defer
 * while Brain follow-ups / Pi deferred actions / streaming continuations are queued.
 */
export function resolveSettledCompletion(
  session: object & { sessionId: string },
  event: unknown,
): { shouldEmit: boolean; stopReason: string; errorMessage?: string; durationMs?: number } {
  const outcome = extractOutcome(session, event, true);
  if (promptRecoverySessionIds.has(session.sessionId)) {
    // A transient failure is being retried by the prompt self-healing layer.
    // Keep the stream open; finalizeTurnCompletionIfNeeded emits terminal pi://complete.
    return { shouldEmit: false, ...outcome };
  }
  if (turnCompletedSessions.has(session)) {
    return { shouldEmit: false, ...outcome };
  }
  const sAny = session as unknown as {
    _deferredSettledActions?: unknown[];
    _followUpMessages?: unknown[];
    isStreaming?: boolean;
  };
  const hasPendingContinuation =
    pendingContinuationSessionIds.delete(session.sessionId) ||
    Boolean(sAny._deferredSettledActions?.length) ||
    Boolean(sAny._followUpMessages?.length) ||
    Boolean(sAny.isStreaming);
  if (hasPendingContinuation) {
    return { shouldEmit: false, ...outcome };
  }
  turnCompletedSessions.add(session);
  lastAgentEndBySession.delete(session);
  turnStartedAtBySession.delete(session);
  lastAssistantDurationBySession.delete(session);
  return { shouldEmit: true, ...outcome };
}

/**
 * OpenHands-aligned terminal invariant: guarantees the renderer always receives
 * `pi://complete` whenever a prompt settles cleanly with no queued continuation turn.
 */
export function finalizeTurnCompletionIfNeeded(
  session: object & { sessionId: string },
  emitRendererEvent: (channel: string, payload: unknown) => void,
): boolean {
  pendingContinuationSessionIds.delete(session.sessionId);
  if (turnCompletedSessions.has(session)) {
    return false;
  }
  const outcome = extractOutcome(session, {}, true);
  turnCompletedSessions.add(session);
  lastAgentEndBySession.delete(session);
  turnStartedAtBySession.delete(session);
  lastAssistantDurationBySession.delete(session);
  emitRendererEvent("pi://complete", {
    sessionId: session.sessionId,
    promptId: "",
    stopReason: outcome.stopReason,
    errorMessage: outcome.errorMessage,
    ...(outcome.durationMs !== undefined ? { durationMs: outcome.durationMs } : {}),
  });
  return true;
}

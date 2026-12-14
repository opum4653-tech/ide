/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const turnCompletedSessions = new WeakSet<object>();
const lastAgentEndBySession = new WeakMap<object, { stopReason: string; errorMessage?: string }>();
const pendingContinuationSessionIds = new Set<string>();
const MAX_PENDING_CONTINUATION_SESSIONS = 256;

interface AgentEndEventLike {
  messages?: Array<{ role?: string; stopReason?: string; errorMessage?: string }>;
  message?: { stopReason?: string; errorMessage?: string };
}

/** Marks that a Brain follow-up/retry has been scheduled on agent_settled so UI stays streaming. */
export function markPendingBrainContinuation(sessionId: string): void {
  if (!sessionId) return;
  if (pendingContinuationSessionIds.size >= MAX_PENDING_CONTINUATION_SESSIONS) {
    const oldest = pendingContinuationSessionIds.values().next().value;
    if (oldest !== undefined) pendingContinuationSessionIds.delete(oldest);
  }
  pendingContinuationSessionIds.add(sessionId);
}

/** Clears a pending Brain continuation mark when follow-up dispatch fails. */
export function clearPendingBrainContinuation(sessionId: string): void {
  if (!sessionId) return;
  pendingContinuationSessionIds.delete(sessionId);
}

/** Clears turn-completion markers when a new agent/turn/retry begins. */
export function resetTurnSettleState(session: object, clearCachedOutcome: boolean): void {
  turnCompletedSessions.delete(session);
  if (clearCachedOutcome) {
    lastAgentEndBySession.delete(session);
  }
}

/** Extracts final assistant stopReason/errorMessage from an agent_end/agent_settled payload. */
function extractOutcome(session: object, event: unknown, useCache: boolean): { stopReason: string; errorMessage?: string } {
  const ev = event as AgentEndEventLike;
  const lastArrayMsg = Array.isArray(ev.messages)
    ? [...ev.messages].reverse().find((m) => m && m.role === "assistant") ?? ev.messages[ev.messages.length - 1]
    : undefined;
  const msg = ev.message ?? lastArrayMsg;
  const cached = useCache ? lastAgentEndBySession.get(session) : undefined;
  const stopReason = typeof msg?.stopReason === "string" ? msg.stopReason : (cached?.stopReason ?? "end_turn");
  const errorMessage = typeof msg?.errorMessage === "string" ? msg.errorMessage : cached?.errorMessage;
  return { stopReason, errorMessage };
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
): { shouldEmit: boolean; stopReason: string; errorMessage?: string } {
  const outcome = extractOutcome(session, event, true);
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
  return { shouldEmit: true, ...outcome };
}

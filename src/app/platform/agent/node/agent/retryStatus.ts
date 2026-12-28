/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const activeAutoRetrySessions = new Set<string>();
const emittedTurnErrorSessions = new Set<string>();

export function markTurnErrorEmitted(sessionId: string): void {
  emittedTurnErrorSessions.add(sessionId);
}

export function clearTurnErrorEmitted(sessionId: string): void {
  emittedTurnErrorSessions.delete(sessionId);
}

export function consumeTurnErrorEmitted(sessionId: string): boolean {
  return emittedTurnErrorSessions.delete(sessionId);
}

export function emitRetryStatusStart(
  sessionId: string,
  emitRendererEvent: (channel: string, payload: unknown) => void,
  opts: {
    attempt?: unknown;
    maxAttempts?: unknown;
    delayMs?: unknown;
    reason?: unknown;
  },
): void {
  const attempt = typeof opts.attempt === "number" && Number.isFinite(opts.attempt) ? opts.attempt : 1;
  const maxAttempts = typeof opts.maxAttempts === "number" && Number.isFinite(opts.maxAttempts) ? opts.maxAttempts : 6;
  const delayMs = typeof opts.delayMs === "number" && Number.isFinite(opts.delayMs) ? Math.max(0, opts.delayMs) : 2000;
  const reason = typeof opts.reason === "string" ? opts.reason : "";
  activeAutoRetrySessions.add(sessionId);
  console.log("[app] pi auto_retry_start", { sessionId, attempt, maxAttempts, delayMs });
  emitRendererEvent("pi://update", {
    sessionId,
    type: "retry_status",
    active: true,
    attempt,
    maxAttempts,
    delayMs,
    reason,
  });
}

export function clearActiveRetryStatus(
  sessionId: string,
  emitRendererEvent: (channel: string, payload: unknown) => void,
): void {
  if (!activeAutoRetrySessions.delete(sessionId)) return;
  emitRendererEvent("pi://update", {
    sessionId,
    type: "retry_status",
    active: false,
  });
}

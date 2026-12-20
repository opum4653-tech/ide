/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { LRUCache } from "lru-cache";

export const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 120_000;

interface StreamActivityState {
  lastActivityAt: number;
  activeTools: Set<string>;
}

const sessionActivity = new LRUCache<string, StreamActivityState>({ max: 512 });

function getOrCreateState(sessionId: string): StreamActivityState {
  let state = sessionActivity.get(sessionId);
  if (!state) {
    state = { lastActivityAt: Date.now(), activeTools: new Set() };
    sessionActivity.set(sessionId, state);
  }
  return state;
}

export function recordModelStreamActivity(
  sessionId: string,
  eventType: string,
  toolCallId?: string,
): void {
  if (!sessionId) return;
  if (eventType === "agent_settled") {
    sessionActivity.delete(sessionId);
    return;
  }
  const state = getOrCreateState(sessionId);
  state.lastActivityAt = Date.now();
  if (eventType === "tool_execution_start" && toolCallId) {
    state.activeTools.add(toolCallId);
  } else if (eventType === "tool_execution_end" && toolCallId) {
    state.activeTools.delete(toolCallId);
  } else if (eventType === "agent_start" || eventType === "agent_end") {
    state.activeTools.clear();
  }
}

/**
 * Guards a single model prompt/continue attempt against silently hung SSE/HTTP sockets:
 * ignores pauses while local tools are executing, and aborts + rejects with a retryable
 * timeout error if no model chunk or lifecycle event arrives within `idleTimeoutMs`.
 */
export async function runWithStreamIdleWatchdog<T>(opts: {
  sessionId: string;
  enabled: boolean;
  signal?: AbortSignal;
  abortSession: () => Promise<void> | void;
  execute: () => Promise<T>;
  idleTimeoutMs?: number;
  pollIntervalMs?: number;
  onTimeoutError?: (message: string) => Error;
}): Promise<T> {
  const { sessionId, enabled, signal, abortSession, execute } = opts;
  if (!enabled || !sessionId) {
    return execute();
  }

  const idleTimeoutMs = Math.max(20, opts.idleTimeoutMs ?? DEFAULT_STREAM_IDLE_TIMEOUT_MS);
  const pollIntervalMs = Math.max(10, Math.min(5_000, opts.pollIntervalMs ?? Math.floor(idleTimeoutMs / 4)));
  const state = getOrCreateState(sessionId);
  state.lastActivityAt = Date.now();

  let settled = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setInterval(() => {
      if (settled || signal?.aborted) return;
      const current = sessionActivity.get(sessionId);
      if (!current || current.activeTools.size > 0) return;
      const idleMs = Date.now() - current.lastActivityAt;
      if (idleMs < idleTimeoutMs) return;

      settled = true;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      Promise.resolve(abortSession()).catch(() => undefined);
      const sec = Math.max(1, Math.round(idleTimeoutMs / 1000));
      const msg = `Stream timed out waiting for model chunk (${sec}s idle)`;
      reject(opts.onTimeoutError ? opts.onTimeoutError(msg) : new Error(msg));
    }, pollIntervalMs);
    timer.unref?.();
  });

  const execPromise = execute().then(
    (value) => {
      settled = true;
      return value;
    },
    (error) => {
      settled = true;
      throw error;
    },
  );

  try {
    return await Promise.race([execPromise, timeoutPromise]);
  } finally {
    settled = true;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    // Prevent unhandled rejection if execute rejects after timeoutPromise already won.
    execPromise.catch(() => undefined);
  }
}

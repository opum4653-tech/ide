/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { LRUCache } from "lru-cache";
import { INITIAL_STREAMING_STATE } from "@app/agent-rpc/stream/streaming-message";
import { IDLE_PHASE } from "@app/agent-rpc/stream/agent-phase";
import type { SessionSlice, UiSessionState } from "./types";

export const MAX_INACTIVE_SESSION_SNAPSHOTS = 24;

export const sessionSnapshots = new Map<string, SessionSlice>();
export const cancelledTurnSessionIds = new LRUCache<string, true>({ max: 512 });
export const armedRetryResetSessionIds = new Set<string>();
const inactiveRecencyLru = new LRUCache<string, true>({ max: 512 });
let pinnedSnapshotSessionIds = new Set<string>();

export function markSessionTurnCancelled(sessionId: string | null | undefined): void {
  if (!sessionId) return;
  cancelledTurnSessionIds.set(sessionId, true);
}

export function clearSessionTurnCancelled(sessionId: string | null | undefined): void {
  if (!sessionId) return;
  cancelledTurnSessionIds.delete(sessionId);
}

export function isSessionTurnCancelled(sessionId: string | null | undefined): boolean {
  return Boolean(sessionId && cancelledTurnSessionIds.has(sessionId));
}

export function setPinnedSnapshots(sessionIds: readonly string[]): void {
  pinnedSnapshotSessionIds = new Set(sessionIds.filter(Boolean));
}

export function touchSnapshotRecency(sessionId: string): void {
  inactiveRecencyLru.set(sessionId, true);
}

export function deleteSnapshotRecency(sessionId: string): void {
  inactiveRecencyLru.delete(sessionId);
}

export function clearAllSnapshotCaches(): void {
  sessionSnapshots.clear();
  inactiveRecencyLru.clear();
  cancelledTurnSessionIds.clear();
  armedRetryResetSessionIds.clear();
}

export interface SnapshotRetentionContext {
  activeSessionId?: string | null;
  runningSessionIds?: ReadonlySet<string>;
  pendingSessionIds?: ReadonlySet<string>;
}

function isProtectedSnapshot(sessionId: string, ctx?: SnapshotRetentionContext): boolean {
  if (pinnedSnapshotSessionIds.has(sessionId)) return true;
  if (!ctx) return false;
  if (ctx.activeSessionId === sessionId) return true;
  if (ctx.runningSessionIds?.has(sessionId)) return true;
  if (ctx.pendingSessionIds?.has(sessionId)) return true;
  return false;
}

export function writeSessionSlice(
  slices: Record<string, SessionSlice>,
  sessionId: string,
  slice: SessionSlice,
  protectedCtx?: SnapshotRetentionContext,
): Record<string, SessionSlice> {
  sessionSnapshots.set(sessionId, slice);
  inactiveRecencyLru.set(sessionId, true);
  const nextSlices: Record<string, SessionSlice> = { ...slices, [sessionId]: slice };
  if (protectedCtx && sessionSnapshots.size > MAX_INACTIVE_SESSION_SNAPSHOTS) {
    const inactiveOldestFirst: string[] = [];
    for (const key of inactiveRecencyLru.rkeys()) {
      if (sessionSnapshots.has(key) && !isProtectedSnapshot(key, protectedCtx)) {
        inactiveOldestFirst.push(key);
      }
    }
    let excess = inactiveOldestFirst.length - MAX_INACTIVE_SESSION_SNAPSHOTS;
    for (const key of inactiveOldestFirst) {
      if (excess <= 0) break;
      sessionSnapshots.delete(key);
      inactiveRecencyLru.delete(key);
      delete nextSlices[key];
      excess -= 1;
    }
  }
  return nextSlices;
}

export function createEmptySlice(): SessionSlice {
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

export function extractSlice(s: UiSessionState): SessionSlice {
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

export function withSetValue(setValue: ReadonlySet<string>, id: string, present: boolean): ReadonlySet<string> {
  const has = setValue.has(id);
  if (has === present) return setValue;
  const next = new Set(setValue);
  if (present) next.add(id);
  else next.delete(id);
  return next;
}

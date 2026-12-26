/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface ReplayDispatch { sequence: number; dispatch: () => void; }
export interface ReplayEvent { id?: string; eventId?: string; sequence?: number; type?: string; [key: string]: unknown; }
export type ReplayFallbackResult = { ok: true; events: ReplayEvent[]; cursor: string | number | null; fallback: boolean } | { ok: false; code: "history-fallback-failed"; message: string; cursor: string | number | null };

export class ReplayCoordinator {
  private readonly delivered = new Set<string>();
  private cursor: string | number | null = null;
  private fallbackComplete = false;
  constructor(private readonly dispatch: (event: ReplayEvent) => void, private readonly telemetry: (name: string, props?: Record<string, unknown>) => void = () => undefined) {}
  private id(event: ReplayEvent): string { return String(event.id ?? event.eventId ?? event.sequence ?? JSON.stringify(event)); }
  consume(events: readonly ReplayEvent[]): ReplayEvent[] {
    const accepted: ReplayEvent[] = [];
    for (const event of events) { const id = this.id(event); if (this.delivered.has(id)) continue; this.delivered.add(id); this.cursor = event.id ?? event.eventId ?? event.sequence ?? this.cursor; accepted.push(event); this.dispatch(event); }
    return accepted;
  }
  async consumeWithFallback(events: readonly ReplayEvent[], options: { gap?: boolean; errorCode?: string; loadHistory: () => Promise<readonly ReplayEvent[]> }): Promise<ReplayFallbackResult> {
    if (!options.gap && !options.errorCode) return { ok: true, events: this.consume(events), cursor: this.cursor, fallback: false };
    if (!this.fallbackComplete) {
      try { const history = await options.loadHistory(); const merged = this.consume([...history, ...events]); this.fallbackComplete = true; this.telemetry("replay/gap-fallback-complete", { count: merged.length }); return { ok: true, events: merged, cursor: this.cursor, fallback: true }; }
      catch (error) { return { ok: false, code: "history-fallback-failed", message: String(error), cursor: this.cursor }; }
    }
    return { ok: true, events: this.consume(events), cursor: this.cursor, fallback: false };
  }
  getCursor(): string | number | null { return this.cursor; }
}

export interface ReplayCursor {
  earliestSequence: number;
  latestSequence: number;
  generation: number;
  available: number;
}

export interface ReplayGapInfo {
   
  requestedFromSequence: number;
   
  earliestSequence: number;
   
  gap: boolean;
   
  missing: number;
}

export interface NinsorAgentEventReplayCoordinator {
  readonly cursor: () => number;
  begin(): void;

  acceptLive(payload: unknown, dispatch: () => void): boolean;
  finish(replayed: readonly ReplayDispatch[]): void;
  fail(): void;
}

function isFiniteSequence(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function eventSequence(payload: unknown): number | undefined {
  if (typeof payload !== "object" || payload === null) return undefined;
  const sequence = (payload as { sequence?: unknown }).sequence;
  return isFiniteSequence(sequence) ? sequence : undefined;
}

export interface ReplayCoverageEntry {
  sequence: number;
}

export function detectReplayGap(
  fromSequence: number,
  cursor: ReplayCursor | undefined,
): ReplayGapInfo {
  const earliest = cursor?.earliestSequence ?? 0;
  const hasCursor = cursor !== undefined;
  const gap = hasCursor && fromSequence > 0 && fromSequence < earliest - 1;
  const missing = gap ? Math.max(0, earliest - fromSequence - 1) : 0;
  return { requestedFromSequence: fromSequence, earliestSequence: earliest, gap, missing };
}

export type ReplayGapReason = "evicted" | "non-contiguous";

export interface ReplayCoverageGap extends ReplayGapInfo {
  reason: ReplayGapReason;
}

export function detectReplayCoverageGap(
  fromSequence: number,
  entries: readonly ReplayCoverageEntry[],
  cursor: ReplayCursor | undefined,
): ReplayCoverageGap | undefined {
  const boundary = detectReplayGap(fromSequence, cursor);
  if (boundary.gap) return { ...boundary, reason: "evicted" };

  const sequences = [...new Set(entries
    .map((entry) => entry.sequence)
    .filter((sequence) => isFiniteSequence(sequence) && sequence > fromSequence))]
    .sort((left, right) => left - right);
  if (sequences.length === 0) return undefined;

  let expected = fromSequence + 1;
  for (const sequence of sequences) {
    if (sequence !== expected) {
      return {
        ...boundary,
        gap: true,
        missing: Math.max(0, sequence - expected),
        reason: "non-contiguous",
      };
    }
    expected += 1;
  }
  return undefined;
}

const MAX_DELIVERED_SEQUENCE_WINDOW = 4096;

export function createNinsorEventReplayCoordinator(initialCursor = 0): NinsorAgentEventReplayCoordinator {
  let lastSequence = isFiniteSequence(initialCursor) ? initialCursor : 0;
  let prunedFloor = lastSequence;
  const deliveredSequences = new Set<number>();
  let replaying = false;
  let pending: ReplayDispatch[] = [];

  const markDelivered = (sequence: number): void => {
    deliveredSequences.add(sequence);
    if (sequence > lastSequence) lastSequence = sequence;
    if (deliveredSequences.size > MAX_DELIVERED_SEQUENCE_WINDOW) {
      const sorted = [...deliveredSequences].sort((a, b) => a - b);
      const excess = sorted.length - MAX_DELIVERED_SEQUENCE_WINDOW / 2;
      for (let i = 0; i < excess; i++) {
        const seq = sorted[i];
        deliveredSequences.delete(seq);
        if (seq > prunedFloor) prunedFloor = seq;
      }
    }
  };

  const hasDelivered = (sequence: number): boolean =>
    sequence <= prunedFloor || deliveredSequences.has(sequence);

  const dispatchOrdered = (events: readonly ReplayDispatch[]): void => {
    const ordered = [...events].sort((left, right) => left.sequence - right.sequence);
    for (const event of ordered) {
      if (hasDelivered(event.sequence)) continue;
      markDelivered(event.sequence);
      try {
        event.dispatch();
      } catch {
         
      }
    }
  };

  return {
    cursor: () => lastSequence,
    begin() {
      replaying = true;
      pending = [];
    },
    acceptLive(payload, dispatch) {
      const sequence = eventSequence(payload);
      if (sequence === undefined) {

        return false;
      }
      if (hasDelivered(sequence)) {

        return true;
      }
      if (replaying) {
        if (!pending.some((event) => event.sequence === sequence)) {
          pending.push({ sequence, dispatch });
        }
        return true;
      }
      dispatchOrdered([{ sequence, dispatch }]);
      return true;
    },
    finish(replayed) {
      const live = pending;
      pending = [];
      replaying = false;
      dispatchOrdered([...replayed, ...live]);
    },
    fail() {
      const live = pending;
      pending = [];
      replaying = false;
      dispatchOrdered(live);
    },
  };
}

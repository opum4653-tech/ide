/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/agent/signals.ts` and `stored-signals.ts`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import type { SqliteDriver } from "./driver";

export type BrainSignalCategory = "user" | "state" | "reactive" | "notification";
export type BrainSignalStatus = "pending" | "taken" | "consumed" | "discarded";

export interface StoredBrainSignal {
  signalId: string;
  threadId: string;
  category: BrainSignalCategory;
  cacheKey?: string;
  transient: boolean;
  status: BrainSignalStatus;
  takenByRunId?: string;
  payload: unknown;
  createdAt: string;
  updatedAt: string;
}

interface SignalRow {
  signal_id: string;
  thread_id: string;
  category: BrainSignalCategory;
  cache_key: string | null;
  transient: number;
  status: BrainSignalStatus;
  taken_by_run_id: string | null;
  payload_json: string;
  created_at: string;
  updated_at: string;
}

function decodeSignal(row: SignalRow): StoredBrainSignal {
  let payload: unknown = null;
  try {
    payload = JSON.parse(row.payload_json);
  } catch {
    payload = null;
  }
  return {
    signalId: row.signal_id,
    threadId: row.thread_id,
    category: row.category,
    ...(row.cache_key ? { cacheKey: row.cache_key } : {}),
    transient: row.transient === 1,
    status: row.status,
    ...(row.taken_by_run_id ? { takenByRunId: row.taken_by_run_id } : {}),
    payload,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class SignalQueueStore {
  constructor(
    private readonly driver: SqliteDriver,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  enqueue(input: {
    signalId?: string;
    threadId: string;
    category: BrainSignalCategory;
    cacheKey?: string;
    transient?: boolean;
    payload: unknown;
  }): Promise<{ deduped: boolean; signal: StoredBrainSignal }> {
    return this.driver.runExclusive((database) => {
      const now = this.now();
      // For state signals with a cacheKey, suppress duplicate identical values even if monotonic version metadata differs
      if (input.category === "state" && input.cacheKey) {
        const latest = database
          .prepare(
            `SELECT * FROM brain_signals
             WHERE thread_id = ? AND category = 'state' AND cache_key = ? AND status IN ('pending', 'taken', 'consumed')
             ORDER BY created_at DESC LIMIT 1`,
          )
          .get(input.threadId, input.cacheKey) as unknown as SignalRow | undefined;
        if (latest) {
          const prevPayload = decodeSignal(latest).payload as { contents?: unknown; dedupeHash?: unknown } | null;
          const nextPayload = input.payload as { contents?: unknown; dedupeHash?: unknown } | null;
          const sameContent =
            prevPayload &&
            nextPayload &&
            prevPayload.contents !== undefined &&
            prevPayload.contents === nextPayload.contents;
          if (sameContent || latest.payload_json === JSON.stringify(input.payload)) {
            return { deduped: true, signal: decodeSignal(latest) };
          }
        }
      }

      const signalId = input.signalId ?? randomUUID();
      const transient = input.transient ? 1 : 0;
      database
        .prepare(
          `INSERT INTO brain_signals(
            signal_id, thread_id, category, cache_key, transient, status, taken_by_run_id, payload_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 'pending', NULL, ?, ?, ?)`,
        )
        .run(
          signalId,
          input.threadId,
          input.category,
          input.cacheKey ?? null,
          transient,
          JSON.stringify(input.payload),
          now,
          now,
        );

      const saved = database
        .prepare("SELECT * FROM brain_signals WHERE signal_id = ?")
        .get(signalId) as unknown as SignalRow;
      return { deduped: false, signal: decodeSignal(saved) };
    });
  }

  takePendingForRun(threadId: string, runId: string, limit = 50): Promise<StoredBrainSignal[]> {
    const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
    // Fast path: probe for pending work in a queue-serialized, transaction-free slot.
    // A drain runs on every model step, and the steady state (after the first
    // step) has nothing pending, so this avoids opening a BEGIN IMMEDIATE/COMMIT
    // on the main process for the common case. Correctness is preserved because
    // the mutation re-reads and re-checks inside the exclusive transaction.
    return this.driver
      .runQueued((database) =>
        Boolean(
          database
            .prepare("SELECT 1 AS present FROM brain_signals WHERE thread_id = ? AND status = 'pending' LIMIT 1")
            .get(threadId),
        ),
      )
      .then((hasPending) => {
        if (!hasPending) return [] as StoredBrainSignal[];
        return this.driver.runExclusive((database) => {
          const pending = database
            .prepare(
              `SELECT * FROM brain_signals
               WHERE thread_id = ? AND status = 'pending'
               ORDER BY created_at ASC
               LIMIT ?`,
            )
            .all(threadId, safeLimit) as unknown as SignalRow[];
          if (pending.length === 0) return [] as StoredBrainSignal[];

          const now = this.now();
          const markTaken = database.prepare(
            "UPDATE brain_signals SET status = 'taken', taken_by_run_id = ?, updated_at = ? WHERE signal_id = ? AND status = 'pending'",
          );
          const taken: StoredBrainSignal[] = [];
          for (const row of pending) {
            const res = markTaken.run(runId, now, row.signal_id);
            if (Number(res.changes) === 1) {
              taken.push(decodeSignal({ ...row, status: "taken", taken_by_run_id: runId, updated_at: now }));
            }
          }
          return taken;
        });
      });
  }

  acknowledgeRun(runId: string): Promise<{ consumed: number; deletedTransient: number }> {
    // Fast path: acknowledging a run that took nothing (the steady state) must not
    // open a write transaction. The mutation re-scopes to the same run id, so a
    // late-taken signal is still handled by the exclusive branch below.
    return this.driver
      .runQueued((database) =>
        Boolean(
          database
            .prepare("SELECT 1 AS present FROM brain_signals WHERE taken_by_run_id = ? AND status = 'taken' LIMIT 1")
            .get(runId),
        ),
      )
      .then((hasTaken) => {
        if (!hasTaken) return { consumed: 0, deletedTransient: 0 };
        return this.driver.runExclusive((database) => {
          const now = this.now();
          const delRes = database
            .prepare("DELETE FROM brain_signals WHERE taken_by_run_id = ? AND status = 'taken' AND transient = 1")
            .run(runId);
          const updRes = database
            .prepare(
              "UPDATE brain_signals SET status = 'consumed', updated_at = ? WHERE taken_by_run_id = ? AND status = 'taken' AND transient = 0",
            )
            .run(now, runId);
          return {
            deletedTransient: Number(delRes.changes),
            consumed: Number(updRes.changes),
          };
        });
      });
  }

  releaseRun(runId: string): Promise<number> {
    return this.driver.runExclusive((database) => {
      const now = this.now();
      const res = database
        .prepare(
          "UPDATE brain_signals SET status = 'pending', taken_by_run_id = NULL, updated_at = ? WHERE taken_by_run_id = ? AND status = 'taken'",
        )
        .run(now, runId);
      return Number(res.changes);
    });
  }

  listSignals(threadId: string, status?: BrainSignalStatus): StoredBrainSignal[] {
    const rows = status
      ? (this.driver.database
          .prepare("SELECT * FROM brain_signals WHERE thread_id = ? AND status = ? ORDER BY created_at ASC")
          .all(threadId, status) as unknown as SignalRow[])
      : (this.driver.database
          .prepare("SELECT * FROM brain_signals WHERE thread_id = ? ORDER BY created_at ASC")
          .all(threadId) as unknown as SignalRow[]);
    return rows.map(decodeSignal);
  }
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/storage/domains/thread-state/base.ts` and `memory/branching.ts`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import type { SqliteDriver } from "./driver";

export interface ThreadStateEntry<T = unknown> {
  threadId: string;
  slotKey: string;
  revision: number;
  value: T;
  updatedAt: string;
}

export interface ThreadBranchRecord {
  threadId: string;
  parentThreadId: string;
  forkEntryId?: string;
  state: "pending" | "ready";
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export class ThreadStateRevisionError extends Error {
  constructor(threadId: string, slotKey: string, expected: number, actual: number) {
    super(`Thread state revision conflict for (${threadId}, ${slotKey}): expected ${expected}, actual ${actual}`);
    this.name = "ThreadStateRevisionError";
  }
}

interface StateRow {
  thread_id: string;
  slot_key: string;
  revision: number;
  value_json: string;
  updated_at: string;
}

interface BranchRow {
  thread_id: string;
  parent_thread_id: string;
  fork_entry_id: string | null;
  state: "pending" | "ready";
  metadata_json: string;
  created_at: string;
  updated_at: string;
}

function parseJsonSafe<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function decodeState<T>(row: StateRow): ThreadStateEntry<T> {
  return {
    threadId: row.thread_id,
    slotKey: row.slot_key,
    revision: row.revision,
    value: parseJsonSafe<T>(row.value_json, undefined as T),
    updatedAt: row.updated_at,
  };
}

function decodeBranch(row: BranchRow): ThreadBranchRecord {
  return {
    threadId: row.thread_id,
    parentThreadId: row.parent_thread_id,
    ...(row.fork_entry_id ? { forkEntryId: row.fork_entry_id } : {}),
    state: row.state,
    metadata: parseJsonSafe<Record<string, unknown>>(row.metadata_json, {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class ThreadStateStore {
  constructor(
    private readonly driver: SqliteDriver,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  getState<T = unknown>(threadId: string, slotKey: string): ThreadStateEntry<T> | undefined {
    const row = this.driver.database
      .prepare("SELECT * FROM brain_thread_state WHERE thread_id = ? AND slot_key = ?")
      .get(threadId, slotKey) as unknown as StateRow | undefined;
    return row ? decodeState<T>(row) : undefined;
  }

  setState<T = unknown>(
    threadId: string,
    slotKey: string,
    value: T,
    expectedRevision?: number,
  ): Promise<ThreadStateEntry<T>> {
    return this.driver.runExclusive((database) => {
      const existing = database
        .prepare("SELECT * FROM brain_thread_state WHERE thread_id = ? AND slot_key = ?")
        .get(threadId, slotKey) as unknown as StateRow | undefined;
      if (expectedRevision !== undefined) {
        const currentRev = existing?.revision ?? 0;
        if (currentRev !== expectedRevision) {
          throw new ThreadStateRevisionError(threadId, slotKey, expectedRevision, currentRev);
        }
      }
      const now = this.now();
      const nextRevision = (existing?.revision ?? 0) + 1;
      database
        .prepare(
          `INSERT INTO brain_thread_state(thread_id, slot_key, revision, value_json, updated_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(thread_id, slot_key) DO UPDATE SET
             revision = excluded.revision,
             value_json = excluded.value_json,
             updated_at = excluded.updated_at`,
        )
        .run(threadId, slotKey, nextRevision, JSON.stringify(value), now);

      const saved = database
        .prepare("SELECT * FROM brain_thread_state WHERE thread_id = ? AND slot_key = ?")
        .get(threadId, slotKey) as unknown as StateRow;
      return decodeState<T>(saved);
    });
  }

  deleteState(threadId: string, slotKey: string): Promise<boolean> {
    return this.driver.runExclusive((database) => {
      const res = database
        .prepare("DELETE FROM brain_thread_state WHERE thread_id = ? AND slot_key = ?")
        .run(threadId, slotKey);
      return Number(res.changes) > 0;
    });
  }

  listBySlot<T = unknown>(slotKey: string): Array<ThreadStateEntry<T>> {
    const rows = this.driver.database
      .prepare("SELECT * FROM brain_thread_state WHERE slot_key = ? ORDER BY updated_at DESC")
      .all(slotKey) as unknown as StateRow[];
    return rows.map((row) => decodeState<T>(row));
  }

  createBranch(input: {
    threadId: string;
    parentThreadId: string;
    forkEntryId?: string;
    state?: "pending" | "ready";
    metadata?: Record<string, unknown>;
  }): Promise<ThreadBranchRecord> {
    return this.driver.runExclusive((database) => {
      const now = this.now();
      database
        .prepare(
          `INSERT INTO brain_thread_branches(
            thread_id, parent_thread_id, fork_entry_id, state, metadata_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(thread_id) DO UPDATE SET
            parent_thread_id = excluded.parent_thread_id,
            fork_entry_id = excluded.fork_entry_id,
            state = excluded.state,
            metadata_json = excluded.metadata_json,
            updated_at = excluded.updated_at`,
        )
        .run(
          input.threadId,
          input.parentThreadId,
          input.forkEntryId ?? null,
          input.state ?? "pending",
          JSON.stringify(input.metadata ?? {}),
          now,
          now,
        );
      const row = database
        .prepare("SELECT * FROM brain_thread_branches WHERE thread_id = ?")
        .get(input.threadId) as unknown as BranchRow;
      return decodeBranch(row);
    });
  }

  markBranchReady(threadId: string): Promise<ThreadBranchRecord | undefined> {
    return this.driver.runExclusive((database) => {
      const now = this.now();
      const res = database
        .prepare("UPDATE brain_thread_branches SET state = 'ready', updated_at = ? WHERE thread_id = ?")
        .run(now, threadId);
      if (Number(res.changes) !== 1) return undefined;
      const row = database
        .prepare("SELECT * FROM brain_thread_branches WHERE thread_id = ?")
        .get(threadId) as unknown as BranchRow;
      return decodeBranch(row);
    });
  }

  getBranch(threadId: string): ThreadBranchRecord | undefined {
    const row = this.driver.database
      .prepare("SELECT * FROM brain_thread_branches WHERE thread_id = ?")
      .get(threadId) as unknown as BranchRow | undefined;
    return row ? decodeBranch(row) : undefined;
  }

  listChildBranches(parentThreadId: string, onlyReady = true): ThreadBranchRecord[] {
    const rows = onlyReady
      ? (this.driver.database
          .prepare(
            "SELECT * FROM brain_thread_branches WHERE parent_thread_id = ? AND state = 'ready' ORDER BY created_at DESC",
          )
          .all(parentThreadId) as unknown as BranchRow[])
      : (this.driver.database
          .prepare("SELECT * FROM brain_thread_branches WHERE parent_thread_id = ? ORDER BY created_at DESC")
          .all(parentThreadId) as unknown as BranchRow[]);
    return rows.map(decodeBranch);
  }
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/background-tasks/` and `evals/`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import type { SqliteDriver } from "./driver";

export type BrainBackgroundTaskStatus = "pending" | "running" | "completed" | "failed" | "cancelled";

export interface BrainBackgroundTaskRecord {
  taskId: string;
  sessionId: string;
  threadId?: string;
  kind: string;
  title: string;
  status: BrainBackgroundTaskStatus;
  pid?: number;
  input: unknown;
  result?: unknown;
  error?: string;
  startedAt: string;
  updatedAt: string;
  finishedAt?: string;
}

export interface BrainScoreRecord {
  scoreId: string;
  scorerId: string;
  runId?: string;
  sessionId?: string;
  threadId?: string;
  score: number;
  passed: boolean;
  reason?: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

interface TaskRow {
  task_id: string;
  session_id: string;
  thread_id: string | null;
  kind: string;
  title: string;
  status: BrainBackgroundTaskStatus;
  pid: number | null;
  input_json: string;
  result_json: string | null;
  error: string | null;
  started_at: string;
  updated_at: string;
  finished_at: string | null;
}

interface ScoreRow {
  score_id: string;
  scorer_id: string;
  run_id: string | null;
  session_id: string | null;
  thread_id: string | null;
  score: number;
  passed: number;
  reason: string | null;
  metadata_json: string;
  created_at: string;
}

function parseJsonSafe<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function decodeTask(row: TaskRow): BrainBackgroundTaskRecord {
  return {
    taskId: row.task_id,
    sessionId: row.session_id,
    ...(row.thread_id ? { threadId: row.thread_id } : {}),
    kind: row.kind,
    title: row.title,
    status: row.status,
    ...(row.pid !== null ? { pid: row.pid } : {}),
    input: parseJsonSafe<unknown>(row.input_json, {}),
    ...(row.result_json !== null ? { result: parseJsonSafe<unknown>(row.result_json, undefined) } : {}),
    ...(row.error !== null ? { error: row.error } : {}),
    startedAt: row.started_at,
    updatedAt: row.updated_at,
    ...(row.finished_at ? { finishedAt: row.finished_at } : {}),
  };
}

function decodeScore(row: ScoreRow): BrainScoreRecord {
  return {
    scoreId: row.score_id,
    scorerId: row.scorer_id,
    ...(row.run_id ? { runId: row.run_id } : {}),
    ...(row.session_id ? { sessionId: row.session_id } : {}),
    ...(row.thread_id ? { threadId: row.thread_id } : {}),
    score: row.score,
    passed: row.passed === 1,
    ...(row.reason !== null ? { reason: row.reason } : {}),
    metadata: parseJsonSafe<Record<string, unknown>>(row.metadata_json, {}),
    createdAt: row.created_at,
  };
}

export class BrainOpsStore {
  constructor(
    private readonly driver: SqliteDriver,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  createTask(input: {
    taskId?: string;
    sessionId: string;
    threadId?: string;
    kind: string;
    title: string;
    status?: BrainBackgroundTaskStatus;
    pid?: number;
    payload?: unknown;
  }): Promise<BrainBackgroundTaskRecord> {
    return this.driver.runExclusive((database) => {
      const taskId = input.taskId ?? randomUUID();
      const now = this.now();
      database
        .prepare(
          `INSERT INTO brain_background_tasks(
            task_id, session_id, thread_id, kind, title, status, pid, input_json, started_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          taskId,
          input.sessionId,
          input.threadId ?? null,
          input.kind,
          input.title,
          input.status ?? "running",
          input.pid ?? null,
          JSON.stringify(input.payload ?? {}),
          now,
          now,
        );
      const row = database
        .prepare("SELECT * FROM brain_background_tasks WHERE task_id = ?")
        .get(taskId) as unknown as TaskRow;
      return decodeTask(row);
    });
  }

  updateTask(
    taskId: string,
    patch: {
      status?: BrainBackgroundTaskStatus;
      pid?: number | null;
      result?: unknown;
      error?: string | null;
    },
  ): Promise<BrainBackgroundTaskRecord | undefined> {
    return this.driver.runExclusive((database) => {
      const existing = database
        .prepare("SELECT * FROM brain_background_tasks WHERE task_id = ?")
        .get(taskId) as unknown as TaskRow | undefined;
      if (!existing) return undefined;

      const nextStatus = patch.status ?? existing.status;
      const terminal = nextStatus === "completed" || nextStatus === "failed" || nextStatus === "cancelled";
      const now = this.now();
      const finishedAt = terminal ? existing.finished_at ?? now : existing.finished_at;

      database
        .prepare(
          `UPDATE brain_background_tasks
           SET status = ?, pid = ?, result_json = ?, error = ?, updated_at = ?, finished_at = ?
           WHERE task_id = ?`,
        )
        .run(
          nextStatus,
          patch.pid === undefined ? existing.pid : patch.pid,
          patch.result === undefined ? existing.result_json : JSON.stringify(patch.result),
          patch.error === undefined ? existing.error : patch.error,
          now,
          finishedAt,
          taskId,
        );
      const row = database
        .prepare("SELECT * FROM brain_background_tasks WHERE task_id = ?")
        .get(taskId) as unknown as TaskRow;
      return decodeTask(row);
    });
  }

  getTask(taskId: string): BrainBackgroundTaskRecord | undefined {
    const row = this.driver.database
      .prepare("SELECT * FROM brain_background_tasks WHERE task_id = ?")
      .get(taskId) as unknown as TaskRow | undefined;
    return row ? decodeTask(row) : undefined;
  }

  listTasks(sessionId?: string): BrainBackgroundTaskRecord[] {
    const rows = sessionId
      ? (this.driver.database
          .prepare("SELECT * FROM brain_background_tasks WHERE session_id = ? ORDER BY updated_at DESC")
          .all(sessionId) as unknown as TaskRow[])
      : (this.driver.database
          .prepare("SELECT * FROM brain_background_tasks ORDER BY updated_at DESC")
          .all() as unknown as TaskRow[]);
    return rows.map(decodeTask);
  }

  listActiveTasksForAdoption(): BrainBackgroundTaskRecord[] {
    const rows = this.driver.database
      .prepare(
        "SELECT * FROM brain_background_tasks WHERE status IN ('pending', 'running') ORDER BY started_at ASC",
      )
      .all() as unknown as TaskRow[];
    return rows.map(decodeTask);
  }

  recordScore(input: {
    scoreId?: string;
    scorerId: string;
    runId?: string;
    sessionId?: string;
    threadId?: string;
    score: number;
    passed: boolean;
    reason?: string;
    metadata?: Record<string, unknown>;
  }): Promise<BrainScoreRecord> {
    return this.driver.runExclusive((database) => {
      const scoreId = input.scoreId ?? randomUUID();
      const now = this.now();
      database
        .prepare(
          `INSERT INTO brain_scores(
            score_id, scorer_id, run_id, session_id, thread_id, score, passed, reason, metadata_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          scoreId,
          input.scorerId,
          input.runId ?? null,
          input.sessionId ?? null,
          input.threadId ?? null,
          input.score,
          input.passed ? 1 : 0,
          input.reason ?? null,
          JSON.stringify(input.metadata ?? {}),
          now,
        );
      const row = database
        .prepare("SELECT * FROM brain_scores WHERE score_id = ?")
        .get(scoreId) as unknown as ScoreRow;
      return decodeScore(row);
    });
  }

  listScores(filter?: { scorerId?: string; sessionId?: string; limit?: number }): BrainScoreRecord[] {
    const safeLimit = Math.max(1, Math.min(500, Math.floor(filter?.limit ?? 100)));
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (filter?.scorerId) {
      clauses.push("scorer_id = ?");
      params.push(filter.scorerId);
    }
    if (filter?.sessionId) {
      clauses.push("session_id = ?");
      params.push(filter.sessionId);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    params.push(safeLimit);
    const rows = this.driver.database
      .prepare(`SELECT * FROM brain_scores ${where} ORDER BY created_at DESC LIMIT ?`)
      .all(...params) as unknown as ScoreRow[];
    return rows.map(decodeScore);
  }
}

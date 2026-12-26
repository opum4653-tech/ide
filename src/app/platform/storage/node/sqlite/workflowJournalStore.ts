/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/storage/domains/workflows/journal.ts`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import type { SqliteDriver } from "./driver";
import { applyStatePatch, type StatePatchOp } from "./brainStatePatch";

export type BrainWorkflowRunStatus =
  | "pending"
  | "running"
  | "suspended"
  | "success"
  | "failed"
  | "canceled";

export type BrainWorkflowEntryInput =
  | { kind: "step"; stepId: string; result: unknown }
  | { kind: "step-patch"; stepId: string; ops: StatePatchOp[] }
  | { kind: "state"; state: Record<string, unknown> }
  | { kind: "state-patch"; ops: StatePatchOp[] }
  | { kind: "state-base"; base: { workflowName: string; runId: string; seq: number } }
  | { kind: "state-draft"; onSeq?: number; ops?: StatePatchOp[]; state?: Record<string, unknown> };

export interface BrainWorkflowRunHeader {
  runId: string;
  workflowName: string;
  threadId?: string;
  resourceId?: string;
  status: BrainWorkflowRunStatus;
  activeStepId?: string;
  runGeneration: number;
  runToken: string;
  lastSeq: number;
  stateSeq: number;
  statePatchCount: number;
  statePatchBytes: number;
  stateBytes: number | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface StoredBrainWorkflowRun extends BrainWorkflowRunHeader {
  state: Record<string, unknown>;
  steps: Record<string, unknown>;
}

export class WorkflowRunFenceError extends Error {
  constructor(runId: string, expectedGeneration: number, actualGeneration: number) {
    super(`Workflow run ${runId} generation fence mismatch (expected ${expectedGeneration}, actual ${actualGeneration})`);
    this.name = "WorkflowRunFenceError";
  }
}

export const WORKFLOW_STATE_CHECKPOINT_PATCHES = 100;

export function isWorkflowCheckpointDue(header: Pick<BrainWorkflowRunHeader, "statePatchCount" | "statePatchBytes" | "stateBytes">): boolean {
  return (
    header.statePatchCount >= WORKFLOW_STATE_CHECKPOINT_PATCHES ||
    (header.stateBytes !== null && header.statePatchBytes > header.stateBytes)
  );
}

interface RunRow {
  run_id: string;
  workflow_name: string;
  thread_id: string | null;
  resource_id: string | null;
  status: BrainWorkflowRunStatus;
  active_step_id: string | null;
  run_generation: number;
  run_token: string;
  last_seq: number;
  state_seq: number;
  state_patch_count: number;
  state_patch_bytes: number;
  state_bytes: number | null;
  header_json: string;
  created_at: string;
  updated_at: string;
}

interface EntryRow {
  seq: number;
  kind: "step" | "step-patch" | "state" | "state-patch" | "state-base" | "state-draft";
  step_id: string | null;
  first_seq: number | null;
  payload_json: string;
}

function parseJsonSafe<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function decodeHeader(row: RunRow): BrainWorkflowRunHeader {
  return {
    runId: row.run_id,
    workflowName: row.workflow_name,
    ...(row.thread_id ? { threadId: row.thread_id } : {}),
    ...(row.resource_id ? { resourceId: row.resource_id } : {}),
    status: row.status,
    ...(row.active_step_id ? { activeStepId: row.active_step_id } : {}),
    runGeneration: row.run_generation,
    runToken: row.run_token,
    lastSeq: row.last_seq,
    stateSeq: row.state_seq,
    statePatchCount: row.state_patch_count,
    statePatchBytes: row.state_patch_bytes,
    stateBytes: row.state_bytes,
    metadata: parseJsonSafe<Record<string, unknown>>(row.header_json, {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class WorkflowJournalStore {
  constructor(
    private readonly driver: SqliteDriver,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  createOrUpdateRun(input: {
    runId: string;
    workflowName: string;
    threadId?: string;
    resourceId?: string;
    status: BrainWorkflowRunStatus;
    activeStepId?: string;
    metadata?: Record<string, unknown>;
    initialState?: Record<string, unknown>;
  }): Promise<BrainWorkflowRunHeader> {
    return this.driver.runExclusive((database) => {
      const now = this.now();
      const existing = database
        .prepare("SELECT * FROM brain_workflow_runs WHERE run_id = ?")
        .get(input.runId) as unknown as RunRow | undefined;

      if (!existing) {
        const runToken = randomUUID();
        const hasInitialState = input.initialState !== undefined;
        const initialJson = hasInitialState ? JSON.stringify(input.initialState) : null;
        const stateBytes = initialJson ? initialJson.length : null;
        const lastSeq = hasInitialState ? 1 : 0;
        const stateSeq = hasInitialState ? 1 : 0;
        database
          .prepare(
            `INSERT INTO brain_workflow_runs(
              run_id, workflow_name, thread_id, resource_id, status, active_step_id,
              run_generation, run_token, last_seq, state_seq, state_patch_count, state_patch_bytes,
              state_bytes, header_json, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 0, 0, ?, ?, ?, ?)`,
          )
          .run(
            input.runId,
            input.workflowName,
            input.threadId ?? null,
            input.resourceId ?? null,
            input.status,
            input.activeStepId ?? null,
            runToken,
            lastSeq,
            stateSeq,
            stateBytes,
            JSON.stringify(input.metadata ?? {}),
            now,
            now,
          );
        if (initialJson) {
          database
            .prepare(
              `INSERT INTO brain_workflow_entries(run_id, seq, kind, step_id, first_seq, payload_json, created_at)
               VALUES (?, 1, 'state', NULL, NULL, ?, ?)`,
            )
            .run(input.runId, initialJson, now);
        }
      } else {
        const mergedMeta = input.metadata
          ? { ...parseJsonSafe<Record<string, unknown>>(existing.header_json, {}), ...input.metadata }
          : parseJsonSafe<Record<string, unknown>>(existing.header_json, {});
        database
          .prepare(
            `UPDATE brain_workflow_runs
             SET status = ?, active_step_id = ?, header_json = ?, updated_at = ?
             WHERE run_id = ?`,
          )
          .run(
            input.status,
            input.activeStepId ?? existing.active_step_id,
            JSON.stringify(mergedMeta),
            now,
            input.runId,
          );
      }

      const row = database
        .prepare("SELECT * FROM brain_workflow_runs WHERE run_id = ?")
        .get(input.runId) as unknown as RunRow;
      return decodeHeader(row);
    });
  }

  claimNextGeneration(runId: string): Promise<BrainWorkflowRunHeader | undefined> {
    return this.driver.runExclusive((database) => {
      const now = this.now();
      const result = database
        .prepare(
          `UPDATE brain_workflow_runs
           SET run_generation = run_generation + 1, updated_at = ?
           WHERE run_id = ?`,
        )
        .run(now, runId);
      if (Number(result.changes) !== 1) return undefined;
      const row = database
        .prepare("SELECT * FROM brain_workflow_runs WHERE run_id = ?")
        .get(runId) as unknown as RunRow;
      return decodeHeader(row);
    });
  }

  appendEntries(input: {
    runId: string;
    expectedGeneration?: number;
    status?: BrainWorkflowRunStatus;
    activeStepId?: string | null;
    metadataPatch?: Record<string, unknown>;
    entries: readonly BrainWorkflowEntryInput[];
  }): Promise<BrainWorkflowRunHeader> {
    return this.driver.runExclusive((database) => {
      const run = database
        .prepare("SELECT * FROM brain_workflow_runs WHERE run_id = ?")
        .get(input.runId) as unknown as RunRow | undefined;
      if (!run) {
        throw new Error(`Workflow run not found: ${input.runId}`);
      }
      if (input.expectedGeneration !== undefined && run.run_generation !== input.expectedGeneration) {
        throw new WorkflowRunFenceError(input.runId, input.expectedGeneration, run.run_generation);
      }

      const now = this.now();
      let seq = run.last_seq;
      let stateSeq = run.state_seq;
      let statePatchCount = run.state_patch_count;
      let statePatchBytes = run.state_patch_bytes;
      let stateBytes = run.state_bytes;

      const insertEntry = database.prepare(
        `INSERT INTO brain_workflow_entries(run_id, seq, kind, step_id, first_seq, payload_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );

      for (const entry of input.entries) {
        seq += 1;
        if (entry.kind === "step") {
          const prev = database
            .prepare(
              `SELECT MIN(COALESCE(first_seq, seq)) AS firstSeq
               FROM brain_workflow_entries
               WHERE run_id = ? AND step_id = ? AND kind IN ('step', 'step-patch')`,
            )
            .get(input.runId, entry.stepId) as { firstSeq: number | null } | undefined;
          const firstSeq = prev?.firstSeq ?? seq;
          database
            .prepare(
              `DELETE FROM brain_workflow_entries
               WHERE run_id = ? AND step_id = ? AND kind IN ('step', 'step-patch')`,
            )
            .run(input.runId, entry.stepId);
          insertEntry.run(input.runId, seq, "step", entry.stepId, firstSeq, JSON.stringify(entry.result), now);
        } else if (entry.kind === "step-patch") {
          insertEntry.run(input.runId, seq, "step-patch", entry.stepId, null, JSON.stringify(entry.ops), now);
        } else if (entry.kind === "state") {
          const payload = JSON.stringify(entry.state);
          insertEntry.run(input.runId, seq, "state", null, null, payload, now);
          stateSeq = seq;
          statePatchCount = 0;
          statePatchBytes = 0;
          stateBytes = payload.length;
        } else if (entry.kind === "state-patch") {
          const payload = JSON.stringify(entry.ops);
          insertEntry.run(input.runId, seq, "state-patch", null, null, payload, now);
          stateSeq = seq;
          statePatchCount += 1;
          statePatchBytes += payload.length;
        } else if (entry.kind === "state-base") {
          insertEntry.run(input.runId, seq, "state-base", null, null, JSON.stringify(entry.base), now);
          stateSeq = seq;
          statePatchCount = 0;
          statePatchBytes = 0;
          stateBytes = null;
        } else {
          insertEntry.run(input.runId, seq, "state-draft", null, null, JSON.stringify(entry), now);
        }
      }

      const nextStatus = input.status ?? run.status;
      const nextActiveStepId =
        input.activeStepId === undefined ? run.active_step_id : input.activeStepId;
      const nextMeta = input.metadataPatch
        ? JSON.stringify({ ...parseJsonSafe<Record<string, unknown>>(run.header_json, {}), ...input.metadataPatch })
        : run.header_json;

      database
        .prepare(
          `UPDATE brain_workflow_runs
           SET status = ?, active_step_id = ?, last_seq = ?, state_seq = ?,
               state_patch_count = ?, state_patch_bytes = ?, state_bytes = ?,
               header_json = ?, updated_at = ?
           WHERE run_id = ?`,
        )
        .run(
          nextStatus,
          nextActiveStepId,
          seq,
          stateSeq,
          statePatchCount,
          statePatchBytes,
          stateBytes,
          nextMeta,
          now,
          input.runId,
        );

      const updated = database
        .prepare("SELECT * FROM brain_workflow_runs WHERE run_id = ?")
        .get(input.runId) as unknown as RunRow;
      return decodeHeader(updated);
    });
  }

  getRunHeader(runId: string): BrainWorkflowRunHeader | undefined {
    const row = this.driver.database
      .prepare("SELECT * FROM brain_workflow_runs WHERE run_id = ?")
      .get(runId) as unknown as RunRow | undefined;
    return row ? decodeHeader(row) : undefined;
  }

  loadRun(runId: string): StoredBrainWorkflowRun | undefined {
    const header = this.getRunHeader(runId);
    if (!header) return undefined;

    const entries = this.driver.database
      .prepare(
        `SELECT seq, kind, step_id, first_seq, payload_json
         FROM brain_workflow_entries
         WHERE run_id = ?
         ORDER BY seq ASC`,
      )
      .all(runId) as unknown as EntryRow[];

    let state: Record<string, unknown> = {};
    const orderedSteps: Array<{ firstSeq: number; stepId: string; value: unknown }> = [];
    const stepById = new Map<string, { firstSeq: number; stepId: string; value: unknown }>();

    for (const entry of entries) {
      if (entry.kind === "state") {
        state = parseJsonSafe<Record<string, unknown>>(entry.payload_json, {});
      } else if (entry.kind === "state-patch") {
        const ops = parseJsonSafe<StatePatchOp[]>(entry.payload_json, []);
        state = applyStatePatch(state, ops);
      } else if (entry.kind === "state-base") {
        const baseRef = parseJsonSafe<{ runId?: string }>(entry.payload_json, {});
        if (baseRef.runId) {
          const parent = this.loadRun(baseRef.runId);
          state = parent ? structuredClone(parent.state) : {};
        }
      } else if (entry.kind === "step" && entry.step_id) {
        const item = {
          firstSeq: entry.first_seq ?? entry.seq,
          stepId: entry.step_id,
          value: parseJsonSafe<unknown>(entry.payload_json, undefined),
        };
        stepById.set(entry.step_id, item);
        orderedSteps.push(item);
      } else if (entry.kind === "step-patch" && entry.step_id) {
        const current = stepById.get(entry.step_id);
        if (current) {
          const ops = parseJsonSafe<StatePatchOp[]>(entry.payload_json, []);
          current.value = applyStatePatch(current.value, ops);
        }
      }
    }

    orderedSteps.sort((a, b) => a.firstSeq - b.firstSeq);
    const steps: Record<string, unknown> = {};
    for (const item of orderedSteps) {
      steps[item.stepId] = item.value;
    }

    return { ...header, state, steps };
  }

  listRecoverableRuns(threadId?: string): BrainWorkflowRunHeader[] {
    const rows = threadId
      ? (this.driver.database
          .prepare(
            `SELECT * FROM brain_workflow_runs
             WHERE thread_id = ? AND status IN ('running', 'suspended', 'pending')
             ORDER BY updated_at DESC`,
          )
          .all(threadId) as unknown as RunRow[])
      : (this.driver.database
          .prepare(
            `SELECT * FROM brain_workflow_runs
             WHERE status IN ('running', 'suspended', 'pending')
             ORDER BY updated_at DESC`,
          )
          .all() as unknown as RunRow[]);
    return rows.map(decodeHeader);
  }
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/memory/src/processors/observational-memory/ARCHITECTURE.md`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import type { SqliteDriver } from "./driver";

export interface ObservationalMemoryFlags {
  isObserving?: boolean;
  isReflecting?: boolean;
  isBufferingObservation?: boolean;
  isBufferingReflection?: boolean;
}

export interface BufferedObservationChunk {
  chunkId: string;
  recordId: string;
  cycleId: string;
  seq: number;
  startAt?: string;
  lastObservedAt: string;
  tokenCount: number;
  content: string;
  createdAt: string;
}

export interface ObservationalMemoryRecord {
  recordId: string;
  scopeKey: string;
  threadId?: string;
  resourceId?: string;
  generationCount: number;
  activeObservations: string;
  lastObservedAt?: string;
  lastBufferedAtTime?: string;
  lastBufferedAtTokens: number;
  pendingMessageTokens: number;
  bufferedReflection?: string;
  reflectedLineCount: number;
  observedMessageIds: string[];
  flags: ObservationalMemoryFlags;
  supersededBy?: string;
  createdAt: string;
  updatedAt: string;
  bufferedChunks: BufferedObservationChunk[];
}

interface OmRecordRow {
  record_id: string;
  scope_key: string;
  thread_id: string | null;
  resource_id: string | null;
  generation_count: number;
  active_observations: string;
  last_observed_at: string | null;
  last_buffered_at_time: string | null;
  last_buffered_at_tokens: number;
  pending_message_tokens: number;
  buffered_reflection: string | null;
  reflected_line_count: number;
  observed_message_ids_json: string;
  flags_json: string;
  superseded_by: string | null;
  created_at: string;
  updated_at: string;
}

interface OmChunkRow {
  chunk_id: string;
  record_id: string;
  cycle_id: string;
  seq: number;
  start_at: string | null;
  last_observed_at: string;
  token_count: number;
  content: string;
  created_at: string;
}

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function decodeChunk(row: OmChunkRow): BufferedObservationChunk {
  return {
    chunkId: row.chunk_id,
    recordId: row.record_id,
    cycleId: row.cycle_id,
    seq: row.seq,
    ...(row.start_at ? { startAt: row.start_at } : {}),
    lastObservedAt: row.last_observed_at,
    tokenCount: row.token_count,
    content: row.content,
    createdAt: row.created_at,
  };
}

function decodeRecord(row: OmRecordRow, chunks: BufferedObservationChunk[]): ObservationalMemoryRecord {
  return {
    recordId: row.record_id,
    scopeKey: row.scope_key,
    ...(row.thread_id ? { threadId: row.thread_id } : {}),
    ...(row.resource_id ? { resourceId: row.resource_id } : {}),
    generationCount: row.generation_count,
    activeObservations: row.active_observations,
    ...(row.last_observed_at ? { lastObservedAt: row.last_observed_at } : {}),
    ...(row.last_buffered_at_time ? { lastBufferedAtTime: row.last_buffered_at_time } : {}),
    lastBufferedAtTokens: row.last_buffered_at_tokens,
    pendingMessageTokens: row.pending_message_tokens,
    ...(row.buffered_reflection !== null ? { bufferedReflection: row.buffered_reflection } : {}),
    reflectedLineCount: row.reflected_line_count,
    observedMessageIds: parseJson<string[]>(row.observed_message_ids_json, []),
    flags: parseJson<ObservationalMemoryFlags>(row.flags_json, {}),
    ...(row.superseded_by ? { supersededBy: row.superseded_by } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    bufferedChunks: chunks,
  };
}

export class ObservationalMemoryStore {
  constructor(
    private readonly driver: SqliteDriver,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  private loadRecordWithChunksSync(database: SqliteDriver["database"], row: OmRecordRow): ObservationalMemoryRecord {
    const chunkRows = database
      .prepare("SELECT * FROM brain_om_chunks WHERE record_id = ? ORDER BY seq ASC")
      .all(row.record_id) as unknown as OmChunkRow[];
    return decodeRecord(row, chunkRows.map(decodeChunk));
  }

  private getHeadRowSync(database: SqliteDriver["database"], scopeKey: string): OmRecordRow | undefined {
    return database
      .prepare(
        `SELECT * FROM brain_om_records
         WHERE scope_key = ? AND superseded_by IS NULL
         ORDER BY generation_count DESC, created_at DESC
         LIMIT 1`,
      )
      .get(scopeKey) as unknown as OmRecordRow | undefined;
  }

  getHeadRecord(scopeKey: string): ObservationalMemoryRecord | undefined {
    const row = this.getHeadRowSync(this.driver.database, scopeKey);
    return row ? this.loadRecordWithChunksSync(this.driver.database, row) : undefined;
  }

  getOrCreateHeadRecord(input: {
    scopeKey: string;
    threadId?: string;
    resourceId?: string;
  }): Promise<ObservationalMemoryRecord> {
    return this.driver.runExclusive((database) => {
      const existing = this.getHeadRowSync(database, input.scopeKey);
      if (existing) return this.loadRecordWithChunksSync(database, existing);

      const now = this.now();
      const recordId = randomUUID();
      database
        .prepare(
          `INSERT INTO brain_om_records(
            record_id, scope_key, thread_id, resource_id, generation_count, active_observations,
            last_buffered_at_tokens, pending_message_tokens, reflected_line_count,
            observed_message_ids_json, flags_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 0, '', 0, 0, 0, '[]', '{}', ?, ?)`,
        )
        .run(recordId, input.scopeKey, input.threadId ?? null, input.resourceId ?? null, now, now);

      const created = database
        .prepare("SELECT * FROM brain_om_records WHERE record_id = ?")
        .get(recordId) as unknown as OmRecordRow;
      return this.loadRecordWithChunksSync(database, created);
    });
  }

  appendBufferedChunk(input: {
    scopeKey: string;
    targetRecordId?: string;
    cycleId: string;
    startAt?: string;
    lastObservedAt: string;
    tokenCount: number;
    content: string;
  }): Promise<{ inserted: boolean; record: ObservationalMemoryRecord }> {
    return this.driver.runExclusive((database) => {
      // Redirect to active head if targetRecordId was superseded while Observer ran
      let head = input.targetRecordId
        ? (database
            .prepare("SELECT * FROM brain_om_records WHERE record_id = ?")
            .get(input.targetRecordId) as unknown as OmRecordRow | undefined)
        : undefined;
      if (!head || head.superseded_by !== null) {
        head = this.getHeadRowSync(database, input.scopeKey);
      }
      if (!head) {
        throw new Error(`No ObservationalMemory head record for scope ${input.scopeKey}`);
      }

      const maxSeqRow = database
        .prepare("SELECT COALESCE(MAX(seq), 0) AS maxSeq FROM brain_om_chunks WHERE record_id = ?")
        .get(head.record_id) as { maxSeq: number };
      const nextSeq = Number(maxSeqRow?.maxSeq ?? 0) + 1;
      const now = this.now();

      const res = database
        .prepare(
          `INSERT INTO brain_om_chunks(
            chunk_id, record_id, cycle_id, seq, start_at, last_observed_at, token_count, content, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(record_id, cycle_id) DO NOTHING`,
        )
        .run(
          randomUUID(),
          head.record_id,
          input.cycleId,
          nextSeq,
          input.startAt ?? null,
          input.lastObservedAt,
          Math.max(0, Math.floor(input.tokenCount)),
          input.content,
          now,
        );

      const inserted = Number(res.changes) === 1;
      if (inserted) {
        database
          .prepare(
            `UPDATE brain_om_records
             SET last_buffered_at_time = ?, last_buffered_at_tokens = last_buffered_at_tokens + ?, updated_at = ?
             WHERE record_id = ?`,
          )
          .run(input.lastObservedAt, Math.max(0, Math.floor(input.tokenCount)), now, head.record_id);
      }

      const fresh = database
        .prepare("SELECT * FROM brain_om_records WHERE record_id = ?")
        .get(head.record_id) as unknown as OmRecordRow;
      return { inserted, record: this.loadRecordWithChunksSync(database, fresh) };
    });
  }

  swapBufferedToActive(input: {
    scopeKey: string;
    chunkIds: readonly string[];
    observedMessageIds?: readonly string[];
  }): Promise<{ activatedCount: number; record: ObservationalMemoryRecord }> {
    return this.driver.runExclusive((database) => {
      const head = this.getHeadRowSync(database, input.scopeKey);
      if (!head) throw new Error(`No ObservationalMemory head record for scope ${input.scopeKey}`);
      if (input.chunkIds.length === 0) {
        return { activatedCount: 0, record: this.loadRecordWithChunksSync(database, head) };
      }

      const idSet = new Set(input.chunkIds);
      const chunks = (
        database
          .prepare("SELECT * FROM brain_om_chunks WHERE record_id = ? ORDER BY seq ASC")
          .all(head.record_id) as unknown as OmChunkRow[]
      ).filter((c) => idSet.has(c.chunk_id));

      if (chunks.length === 0) {
        return { activatedCount: 0, record: this.loadRecordWithChunksSync(database, head) };
      }

      const appendedText = chunks.map((c) => c.content.trim()).filter(Boolean).join("\n");
      const nextActive = [head.active_observations.trim(), appendedText].filter(Boolean).join("\n");
      const lastActivated = chunks[chunks.length - 1]!;
      const activatedTokens = chunks.reduce((sum, c) => sum + c.token_count, 0);
      const existingIds = new Set(parseJson<string[]>(head.observed_message_ids_json, []));
      for (const msgId of input.observedMessageIds ?? []) existingIds.add(msgId);

      const deleteStmt = database.prepare("DELETE FROM brain_om_chunks WHERE chunk_id = ? AND record_id = ?");
      for (const chunk of chunks) {
        deleteStmt.run(chunk.chunk_id, head.record_id);
      }

      const now = this.now();
      database
        .prepare(
          `UPDATE brain_om_records
           SET active_observations = ?,
               last_observed_at = ?,
               pending_message_tokens = MAX(0, pending_message_tokens - ?),
               observed_message_ids_json = ?,
               updated_at = ?
           WHERE record_id = ?`,
        )
        .run(
          nextActive,
          lastActivated.last_observed_at,
          activatedTokens,
          JSON.stringify([...existingIds]),
          now,
          head.record_id,
        );

      const fresh = database
        .prepare("SELECT * FROM brain_om_records WHERE record_id = ?")
        .get(head.record_id) as unknown as OmRecordRow;
      return { activatedCount: chunks.length, record: this.loadRecordWithChunksSync(database, fresh) };
    });
  }

  appendSyncObservation(input: {
    scopeKey: string;
    observationsText: string;
    lastObservedAt: string;
    observedMessageIds?: readonly string[];
  }): Promise<ObservationalMemoryRecord> {
    return this.driver.runExclusive((database) => {
      const head = this.getHeadRowSync(database, input.scopeKey);
      if (!head) throw new Error(`No ObservationalMemory head record for scope ${input.scopeKey}`);

      const nextActive = [head.active_observations.trim(), input.observationsText.trim()]
        .filter(Boolean)
        .join("\n");
      const existingIds = new Set(parseJson<string[]>(head.observed_message_ids_json, []));
      for (const id of input.observedMessageIds ?? []) existingIds.add(id);

      const now = this.now();
      database
        .prepare(
          `UPDATE brain_om_records
           SET active_observations = ?, last_observed_at = ?, pending_message_tokens = 0,
               observed_message_ids_json = ?, updated_at = ?
           WHERE record_id = ?`,
        )
        .run(nextActive, input.lastObservedAt, JSON.stringify([...existingIds]), now, head.record_id);

      const fresh = database
        .prepare("SELECT * FROM brain_om_records WHERE record_id = ?")
        .get(head.record_id) as unknown as OmRecordRow;
      return this.loadRecordWithChunksSync(database, fresh);
    });
  }

  createReflectionGeneration(input: {
    scopeKey: string;
    reflectedText: string;
    reflectedLineCount: number;
  }): Promise<ObservationalMemoryRecord> {
    return this.driver.runExclusive((database) => {
      const oldHead = this.getHeadRowSync(database, input.scopeKey);
      if (!oldHead) throw new Error(`No ObservationalMemory head record for scope ${input.scopeKey}`);

      // Preserve any observation lines activated after reflectedLineCount (prevents race loss!)
      const activeLines = oldHead.active_observations ? oldHead.active_observations.split(/\r?\n/u) : [];
      const tailLines = activeLines.slice(Math.max(0, input.reflectedLineCount));
      const mergedObservations = [input.reflectedText.trim(), ...tailLines].filter(Boolean).join("\n");

      const newRecordId = randomUUID();
      const now = this.now();

      database
        .prepare(
          `INSERT INTO brain_om_records(
            record_id, scope_key, thread_id, resource_id, generation_count, active_observations,
            last_observed_at, last_buffered_at_time, last_buffered_at_tokens, pending_message_tokens,
            buffered_reflection, reflected_line_count, observed_message_ids_json, flags_json,
            superseded_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?, '{}', NULL, ?, ?)`,
        )
        .run(
          newRecordId,
          oldHead.scope_key,
          oldHead.thread_id,
          oldHead.resource_id,
          oldHead.generation_count + 1,
          mergedObservations,
          oldHead.last_observed_at,
          oldHead.last_buffered_at_time,
          oldHead.last_buffered_at_tokens,
          oldHead.pending_message_tokens,
          oldHead.observed_message_ids_json,
          now,
          now,
        );

      // Carry forward all unactivated buffered chunks so rollover never strands chunks (P1 invariant)
      database
        .prepare("UPDATE brain_om_chunks SET record_id = ? WHERE record_id = ?")
        .run(newRecordId, oldHead.record_id);

      database
        .prepare("UPDATE brain_om_records SET superseded_by = ?, updated_at = ? WHERE record_id = ?")
        .run(newRecordId, now, oldHead.record_id);

      const newRow = database
        .prepare("SELECT * FROM brain_om_records WHERE record_id = ?")
        .get(newRecordId) as unknown as OmRecordRow;
      return this.loadRecordWithChunksSync(database, newRow);
    });
  }

  updatePendingTokens(scopeKey: string, pendingMessageTokens: number): Promise<void> {
    return this.driver.runExclusive((database) => {
      const head = this.getHeadRowSync(database, scopeKey);
      if (!head) return;
      database
        .prepare("UPDATE brain_om_records SET pending_message_tokens = ?, updated_at = ? WHERE record_id = ?")
        .run(Math.max(0, Math.floor(pendingMessageTokens)), this.now(), head.record_id);
    });
  }

  updateFlags(scopeKey: string, flags: Partial<ObservationalMemoryFlags>): Promise<void> {
    return this.driver.runExclusive((database) => {
      const head = this.getHeadRowSync(database, scopeKey);
      if (!head) return;
      const merged = { ...parseJson<ObservationalMemoryFlags>(head.flags_json, {}), ...flags };
      database
        .prepare("UPDATE brain_om_records SET flags_json = ?, updated_at = ? WHERE record_id = ?")
        .run(JSON.stringify(merged), this.now(), head.record_id);
    });
  }

  listGenerations(scopeKey: string): ObservationalMemoryRecord[] {
    const rows = this.driver.database
      .prepare("SELECT * FROM brain_om_records WHERE scope_key = ? ORDER BY generation_count ASC")
      .all(scopeKey) as unknown as OmRecordRow[];
    return rows.map((row) => this.loadRecordWithChunksSync(this.driver.database, row));
  }
}

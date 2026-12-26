/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash, randomUUID } from "node:crypto";
import type { SqliteDriver } from "./driver";

export interface RewindTurnEntryRecord {
  entryId: string;
  sessionId: string;
  promptId: string;
  toolCallId: string;
  toolName: string;
  pathKey: string;
  filePath: string;
  exists: boolean;
  content: string | null;
  blobSha256?: string;
  capturedAt: number;
}

export interface RewindDecisionRow {
  sessionId: string;
  pathKey: string;
  filePath: string;
  action: "keep" | "undo";
  toolCallIds: string[];
  decidedAt: number;
}

export function computeContentSha256(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

export class RewindBlobStore {
  constructor(
    private readonly driver: SqliteDriver,
    private readonly nowIso: () => string = () => new Date().toISOString(),
  ) {}

  recordTurnSnapshot(input: {
    sessionId: string;
    promptId?: string | null;
    toolCallId: string;
    toolName: string;
    pathKey: string;
    filePath: string;
    exists: boolean;
    content: string | null;
    capturedAt?: number;
  }): Promise<string | undefined> {
    return this.driver.runExclusive((database) => {
      const promptId = input.promptId ?? "";
      const capturedAt = input.capturedAt ?? Date.now();
      let blobSha256: string | null = null;
      if (input.exists && input.content !== null) {
        blobSha256 = computeContentSha256(input.content);
        database
          .prepare(
            `INSERT OR IGNORE INTO rewind_blobs(sha256, byte_length, content, created_at)
             VALUES (?, ?, ?, ?)`,
          )
          .run(blobSha256, Buffer.byteLength(input.content, "utf8"), input.content, this.nowIso());
      }

      database
        .prepare(
          `INSERT INTO rewind_turn_entries(entry_id, session_id, prompt_id, tool_call_id, tool_name, path_key, file_path, existed, blob_sha256, captured_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(session_id, prompt_id, tool_call_id, path_key) DO UPDATE SET
             blob_sha256 = excluded.blob_sha256,
             existed = excluded.existed,
             captured_at = excluded.captured_at`,
        )
        .run(
          `rwe-${randomUUID()}`,
          input.sessionId,
          promptId,
          input.toolCallId,
          input.toolName,
          input.pathKey,
          input.filePath,
          input.exists ? 1 : 0,
          blobSha256,
          capturedAt,
        );

      return blobSha256 ?? undefined;
    });
  }

  listTurnEntries(sessionId: string, promptId?: string | null): RewindTurnEntryRecord[] {
    const sql =
      promptId !== undefined
        ? `SELECT e.*, b.content AS blob_content
           FROM rewind_turn_entries e
           LEFT JOIN rewind_blobs b ON b.sha256 = e.blob_sha256
           WHERE e.session_id = ? AND e.prompt_id = ?
           ORDER BY e.captured_at ASC`
        : `SELECT e.*, b.content AS blob_content
           FROM rewind_turn_entries e
           LEFT JOIN rewind_blobs b ON b.sha256 = e.blob_sha256
           WHERE e.session_id = ?
           ORDER BY e.captured_at ASC`;

    const rows = (
      promptId !== undefined
        ? this.driver.database.prepare(sql).all(sessionId, promptId ?? "")
        : this.driver.database.prepare(sql).all(sessionId)
    ) as Array<{
      entry_id: string;
      session_id: string;
      prompt_id: string;
      tool_call_id: string;
      tool_name: string;
      path_key: string;
      file_path: string;
      existed: number;
      blob_sha256: string | null;
      blob_content: string | null;
      captured_at: number;
    }>;

    return rows.map((r) => ({
      entryId: r.entry_id,
      sessionId: r.session_id,
      promptId: r.prompt_id,
      toolCallId: r.tool_call_id,
      toolName: r.tool_name,
      pathKey: r.path_key,
      filePath: r.file_path,
      exists: r.existed === 1,
      content: r.existed === 1 ? (r.blob_content ?? "") : null,
      ...(r.blob_sha256 ? { blobSha256: r.blob_sha256 } : {}),
      capturedAt: r.captured_at,
    }));
  }

  deletePromptEntries(sessionId: string, promptIds: readonly string[]): Promise<number> {
    if (promptIds.length === 0) return Promise.resolve(0);
    return this.driver.runExclusive((database) => {
      const placeholders = promptIds.map(() => "?").join(", ");
      const res = database
        .prepare(`DELETE FROM rewind_turn_entries WHERE session_id = ? AND prompt_id IN (${placeholders})`)
        .run(sessionId, ...promptIds);
      // Garbage-collect orphaned content-addressed blobs
      database.exec(
        "DELETE FROM rewind_blobs WHERE sha256 NOT IN (SELECT DISTINCT blob_sha256 FROM rewind_turn_entries WHERE blob_sha256 IS NOT NULL)",
      );
      return Number(res.changes);
    });
  }

  saveDecision(input: {
    sessionId: string;
    pathKey: string;
    filePath: string;
    action: "keep" | "undo";
    toolCallIds: readonly string[];
    decidedAt?: number;
  }): Promise<void> {
    return this.driver.runExclusive((database) => {
      database
        .prepare(
          `INSERT INTO rewind_decisions(session_id, path_key, file_path, action, tool_call_ids_json, decided_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(session_id, path_key) DO UPDATE SET
             file_path = excluded.file_path,
             action = excluded.action,
             tool_call_ids_json = excluded.tool_call_ids_json,
             decided_at = excluded.decided_at`,
        )
        .run(
          input.sessionId,
          input.pathKey,
          input.filePath,
          input.action,
          JSON.stringify([...new Set(input.toolCallIds)]),
          input.decidedAt ?? Date.now(),
        );
    });
  }

  listDecisions(sessionId: string): RewindDecisionRow[] {
    const rows = this.driver.database
      .prepare("SELECT * FROM rewind_decisions WHERE session_id = ? ORDER BY decided_at DESC")
      .all(sessionId) as Array<{
      session_id: string;
      path_key: string;
      file_path: string;
      action: "keep" | "undo";
      tool_call_ids_json: string;
      decided_at: number;
    }>;
    return rows.map((r) => ({
      sessionId: r.session_id,
      pathKey: r.path_key,
      filePath: r.file_path,
      action: r.action,
      toolCallIds: JSON.parse(r.tool_call_ids_json || "[]") as string[],
      decidedAt: r.decided_at,
    }));
  }

  clearSession(sessionId: string): Promise<void> {
    return this.driver.runExclusive((database) => {
      database.prepare("DELETE FROM rewind_turn_entries WHERE session_id = ?").run(sessionId);
      database.prepare("DELETE FROM rewind_decisions WHERE session_id = ?").run(sessionId);
      database.exec(
        "DELETE FROM rewind_blobs WHERE sha256 NOT IN (SELECT DISTINCT blob_sha256 FROM rewind_turn_entries WHERE blob_sha256 IS NOT NULL)",
      );
    });
  }

  listAllSessionIds(): string[] {
    const rows = this.driver.database
      .prepare(
        `SELECT session_id FROM rewind_turn_entries
         UNION
         SELECT session_id FROM rewind_decisions`,
      )
      .all() as Array<{ session_id: string }>;
    return rows.map((r) => r.session_id);
  }

  syncSessionState(
    sessionId: string,
    promptMap: Record<
      string,
      Array<{
        toolCallId: string;
        toolName: string;
        pathKey: string;
        filePath: string;
        exists: boolean;
        content: string | null;
        capturedAt: number;
      }>
    >,
    decisionMap: Record<
      string,
      {
        pathKey: string;
        filePath: string;
        action: "keep" | "undo";
        toolCallIds: string[];
        decidedAt: number;
      }
    >,
  ): Promise<void> {
    return this.driver.runExclusive((database) => {
      const nowIso = this.nowIso();
      database.prepare("DELETE FROM rewind_turn_entries WHERE session_id = ?").run(sessionId);
      database.prepare("DELETE FROM rewind_decisions WHERE session_id = ?").run(sessionId);

      const insBlob = database.prepare(
        "INSERT OR IGNORE INTO rewind_blobs(sha256, byte_length, content, created_at) VALUES (?, ?, ?, ?)",
      );
      const insEntry = database.prepare(
        `INSERT INTO rewind_turn_entries(entry_id, session_id, prompt_id, tool_call_id, tool_name, path_key, file_path, existed, blob_sha256, captured_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(session_id, prompt_id, tool_call_id, path_key) DO UPDATE SET
           blob_sha256 = excluded.blob_sha256,
           existed = excluded.existed,
           captured_at = excluded.captured_at`,
      );

      for (const [promptId, entries] of Object.entries(promptMap)) {
        for (const item of entries) {
          let blobSha256: string | null = null;
          if (item.exists && item.content !== null) {
            blobSha256 = computeContentSha256(item.content);
            insBlob.run(blobSha256, Buffer.byteLength(item.content, "utf8"), item.content, nowIso);
          }
          insEntry.run(
            `rwe-${randomUUID()}`,
            sessionId,
            promptId,
            item.toolCallId,
            item.toolName,
            item.pathKey,
            item.filePath,
            item.exists ? 1 : 0,
            blobSha256,
            item.capturedAt,
          );
        }
      }

      const insDecision = database.prepare(
        `INSERT INTO rewind_decisions(session_id, path_key, file_path, action, tool_call_ids_json, decided_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(session_id, path_key) DO UPDATE SET
           file_path = excluded.file_path,
           action = excluded.action,
           tool_call_ids_json = excluded.tool_call_ids_json,
           decided_at = excluded.decided_at`,
      );
      for (const [pathKey, decision] of Object.entries(decisionMap)) {
        insDecision.run(
          sessionId,
          decision.pathKey || pathKey,
          decision.filePath,
          decision.action,
          JSON.stringify([...new Set(decision.toolCallIds)]),
          decision.decidedAt,
        );
      }

      database.exec(
        "DELETE FROM rewind_blobs WHERE sha256 NOT IN (SELECT DISTINCT blob_sha256 FROM rewind_turn_entries WHERE blob_sha256 IS NOT NULL)",
      );
    });
  }

  countDistinctBlobs(): number {
    const row = this.driver.database.prepare("SELECT COUNT(*) AS cnt FROM rewind_blobs").get() as { cnt: number };
    return row?.cnt ?? 0;
  }
}

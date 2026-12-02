/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from "node:crypto";
import type { SqliteDriver } from "./driver";

export type CanvasKind = "markdown" | "html" | "react" | "svg" | "code" | "image" | "pdf";

export interface CanvasDocument {
  canvasId: string;
   
  sessionId: string | null;
  kind: CanvasKind;
  title: string;
   
  documentRef?: string;
   
  sourcePath?: string;
  createdAt: string;
  metadata: Record<string, unknown>;
}

export interface CanvasRevision {
  canvasId: string;
  seq: number;
  content: string;
  contentHash: string;
  author: string;
  createdAt: string;
}

export interface CanvasDocumentInput {
  canvasId: string;
  sessionId?: string | null;
  kind: CanvasKind;
  title?: string;
  documentRef?: string;
  sourcePath?: string;
  metadata?: Record<string, unknown>;
}

export interface CanvasCatalogOptions {
   
  dedupeRevisions?: boolean;
  now?: () => string;
}

interface CanvasDocumentRow {
  canvas_id: string;
  session_id: string | null;
  kind: string;
  title: string;
  source_ref: string | null;
  source_path: string | null;
  metadata_json: string;
  created_at: string;
}

interface CanvasRevisionRow {
  canvas_id: string;
  seq: number;
  content: string;
  content_hash: string;
  author: string;
  created_at: string;
}

function parseMetadata(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch {
     
  }
  return {};
}

function documentFromRow(row: CanvasDocumentRow): CanvasDocument {
  return {
    canvasId: row.canvas_id,
    sessionId: row.session_id,
    kind: row.kind as CanvasKind,
    title: row.title,
    ...(row.source_ref ? { documentRef: row.source_ref } : {}),
    ...(row.source_path ? { sourcePath: row.source_path } : {}),
    createdAt: row.created_at,
    metadata: parseMetadata(row.metadata_json),
  };
}

function revisionFromRow(row: CanvasRevisionRow): CanvasRevision {
  return {
    canvasId: row.canvas_id,
    seq: row.seq,
    content: row.content,
    contentHash: row.content_hash,
    author: row.author,
    createdAt: row.created_at,
  };
}

function hashContent(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

export class CanvasCatalog {
  constructor(private readonly driver: SqliteDriver, private readonly options: CanvasCatalogOptions = {}) {}

  private get dedupe(): boolean {
    return this.options.dedupeRevisions !== false;
  }

  private now(): string {
    return (this.options.now ?? (() => new Date().toISOString()))();
  }

  upsertDocument(input: CanvasDocumentInput): void {
    const now = this.now();
    this.driver.runExclusiveSync((database) => {
      database.prepare(`
        INSERT INTO canvas_documents(
          canvas_id, session_id, kind, title, source_ref, source_path, metadata_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(canvas_id) DO UPDATE SET
          session_id = excluded.session_id,
          kind = excluded.kind,
          title = excluded.title,
          source_ref = excluded.source_ref,
          source_path = excluded.source_path,
          metadata_json = excluded.metadata_json,
          updated_at = excluded.updated_at
      `).run(
        input.canvasId,
        input.sessionId ?? null,
        input.kind,
        input.title ?? "",
        input.documentRef ?? null,
        input.sourcePath ?? null,
        JSON.stringify(input.metadata ?? {}),
        now,
        now,
      );
    });
  }

  getDocument(canvasId: string): CanvasDocument | undefined {
    const row = this.driver.database
      .prepare(`SELECT * FROM canvas_documents WHERE canvas_id = ?`)
      .get(canvasId) as CanvasDocumentRow | undefined;
    return row ? documentFromRow(row) : undefined;
  }

  listDocuments(sessionId?: string): CanvasDocument[] {
    const rows = (sessionId === undefined
      ? this.driver.database.prepare(`SELECT * FROM canvas_documents ORDER BY updated_at DESC`).all()
      : this.driver.database
        .prepare(`SELECT * FROM canvas_documents WHERE session_id = ? ORDER BY updated_at DESC`)
        .all(sessionId)) as unknown as CanvasDocumentRow[];
    return rows.map(documentFromRow);
  }

  saveRevision(canvasId: string, content: string, author = "user"): CanvasRevision {
    const contentHash = hashContent(content);
    return this.driver.runExclusiveSync((database) => {
      const latest = database
        .prepare(`SELECT * FROM canvas_revisions WHERE canvas_id = ? ORDER BY seq DESC LIMIT 1`)
        .get(canvasId) as CanvasRevisionRow | undefined;
      if (latest && this.dedupe && latest.content_hash === contentHash) return revisionFromRow(latest);
      const seq = (latest?.seq ?? 0) + 1;
      const createdAt = this.now();
      database.prepare(`
        INSERT INTO canvas_revisions(canvas_id, seq, content, content_hash, author, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(canvasId, seq, content, contentHash, author, createdAt);
      database.prepare(`UPDATE canvas_documents SET updated_at = ? WHERE canvas_id = ?`).run(createdAt, canvasId);
      return { canvasId, seq, content, contentHash, author, createdAt } satisfies CanvasRevision;
    });
  }

  latestRevision(canvasId: string): CanvasRevision | undefined {
    const row = this.driver.database
      .prepare(`SELECT * FROM canvas_revisions WHERE canvas_id = ? ORDER BY seq DESC LIMIT 1`)
      .get(canvasId) as CanvasRevisionRow | undefined;
    return row ? revisionFromRow(row) : undefined;
  }

  listRevisions(canvasId: string, limit = 100): CanvasRevision[] {
    const rows = this.driver.database
      .prepare(`SELECT * FROM canvas_revisions WHERE canvas_id = ? ORDER BY seq DESC LIMIT ?`)
      .all(canvasId, Math.max(1, Math.min(limit, 1_000))) as unknown as CanvasRevisionRow[];
    return rows.map(revisionFromRow);
  }

  markSaved(canvasId: string, sourcePath: string): void {
    this.driver.runExclusiveSync((database) => {
      database
        .prepare(`UPDATE canvas_documents SET source_path = ?, updated_at = ? WHERE canvas_id = ?`)
        .run(sourcePath, this.now(), canvasId);
    });
  }

  deleteDocument(canvasId: string): void {
    this.driver.runExclusiveSync((database) => {
      database.prepare(`DELETE FROM canvas_revisions WHERE canvas_id = ?`).run(canvasId);
      database.prepare(`DELETE FROM canvas_documents WHERE canvas_id = ?`).run(canvasId);
    });
  }
}

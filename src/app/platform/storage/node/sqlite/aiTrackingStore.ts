/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { aiTrackingDir } from "../paths";

const nodeRequire = createRequire(import.meta.url);

export type AiCodeSource = "tab" | "composer" | "agent" | "subagent";

export interface AiCodeHashInput {
  hash: string;
  source: AiCodeSource;
  fileExtension?: string;
  fileName?: string;
  requestId?: string;
  conversationId?: string;
  model?: string;
  timestamp?: number;
}

export interface ScoredCommitInput {
  commitHash: string;
  branchName: string;
  linesAdded: number;
  linesDeleted: number;
  tabLinesAdded?: number;
  tabLinesDeleted?: number;
  composerLinesAdded?: number;
  composerLinesDeleted?: number;
  humanLinesAdded?: number;
  humanLinesDeleted?: number;
  blankLinesAdded?: number;
  blankLinesDeleted?: number;
  commitMessage?: string;
  commitDate?: string;
  v1AiPercentage?: string;
  v2AiPercentage?: string;
}

export interface ConversationSummaryInput {
  conversationId: string;
  title?: string;
  tldr?: string;
  overview?: string;
  summaryBullets?: string[];
  model?: string;
  mode?: string;
}

export interface VerificationRunInput {
  sessionId?: string;
  kind: "typecheck" | "test" | "lint" | "build";
  passed: boolean;
  durationMs: number;
  summary?: string;
}

export class AiTrackingStore {
  private readonly db: DatabaseSync;

  constructor(dbPath = join(aiTrackingDir(), "ai-code-tracking.sqlite")) {
    mkdirSync(dirname(dbPath), { recursive: true });
    const { DatabaseSync: SqliteDatabaseSync } = nodeRequire("node:sqlite") as typeof import("node:sqlite");
    this.db = new SqliteDatabaseSync(dbPath);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA busy_timeout = 5000;");
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS ai_code_hashes (
        hash TEXT PRIMARY KEY,
        source TEXT NOT NULL,
        fileExtension TEXT,
        fileName TEXT,
        requestId TEXT,
        conversationId TEXT,
        timestamp INTEGER,
        model TEXT,
        createdAt INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_ai_code_hashes_createdAt ON ai_code_hashes(createdAt);

      CREATE TABLE IF NOT EXISTS scored_commits (
        commitHash TEXT NOT NULL,
        branchName TEXT NOT NULL,
        scoredAt INTEGER NOT NULL,
        linesAdded INTEGER,
        linesDeleted INTEGER,
        tabLinesAdded INTEGER,
        tabLinesDeleted INTEGER,
        composerLinesAdded INTEGER,
        composerLinesDeleted INTEGER,
        humanLinesAdded INTEGER,
        humanLinesDeleted INTEGER,
        blankLinesAdded INTEGER,
        blankLinesDeleted INTEGER,
        commitMessage TEXT,
        commitDate TEXT,
        v1AiPercentage TEXT,
        v2AiPercentage TEXT,
        PRIMARY KEY (commitHash, branchName)
      );
      CREATE INDEX IF NOT EXISTS idx_scored_commits_scoredAt ON scored_commits(scoredAt);

      CREATE TABLE IF NOT EXISTS tracking_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS conversation_summaries (
        conversationId TEXT PRIMARY KEY,
        title TEXT,
        tldr TEXT,
        overview TEXT,
        summaryBullets TEXT,
        model TEXT,
        mode TEXT,
        updatedAt INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_conversation_summaries_updatedAt ON conversation_summaries(updatedAt);

      CREATE TABLE IF NOT EXISTS tracked_file_content (
        gitPath TEXT PRIMARY KEY,
        content TEXT NOT NULL,
        conversationId TEXT,
        model TEXT,
        fileExtension TEXT,
        createdAt INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_tracked_file_content_createdAt ON tracked_file_content(createdAt);

      CREATE TABLE IF NOT EXISTS ai_deleted_files (
        gitPath TEXT NOT NULL,
        composerId TEXT,
        conversationId TEXT,
        model TEXT,
        deletedAt INTEGER NOT NULL,
        PRIMARY KEY (gitPath, deletedAt)
      );
      CREATE INDEX IF NOT EXISTS idx_ai_deleted_files_deletedAt ON ai_deleted_files(deletedAt);

      CREATE TABLE IF NOT EXISTS edit_tool_outcomes (
        modelFamily TEXT NOT NULL,
        toolName TEXT NOT NULL,
        successCount INTEGER NOT NULL DEFAULT 0,
        failureCount INTEGER NOT NULL DEFAULT 0,
        updatedAt INTEGER NOT NULL,
        PRIMARY KEY (modelFamily, toolName)
      );

      CREATE TABLE IF NOT EXISTS verification_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sessionId TEXT,
        kind TEXT NOT NULL,
        passed INTEGER NOT NULL,
        durationMs INTEGER NOT NULL,
        summary TEXT,
        createdAt INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_verification_runs_createdAt ON verification_runs(createdAt);
    `);
  }

  recordCodeHash(input: AiCodeHashInput): void {
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO ai_code_hashes (hash, source, fileExtension, fileName, requestId, conversationId, timestamp, model, createdAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(hash) DO UPDATE SET
           source = excluded.source,
           conversationId = COALESCE(excluded.conversationId, ai_code_hashes.conversationId),
           model = COALESCE(excluded.model, ai_code_hashes.model)`,
      )
      .run(
        input.hash,
        input.source,
        input.fileExtension ?? null,
        input.fileName ?? null,
        input.requestId ?? null,
        input.conversationId ?? null,
        input.timestamp ?? now,
        input.model ?? null,
        now,
      );
  }

  recordScoredCommit(input: ScoredCommitInput): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO scored_commits (
          commitHash, branchName, scoredAt, linesAdded, linesDeleted,
          tabLinesAdded, tabLinesDeleted, composerLinesAdded, composerLinesDeleted,
          humanLinesAdded, humanLinesDeleted, blankLinesAdded, blankLinesDeleted,
          commitMessage, commitDate, v1AiPercentage, v2AiPercentage
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.commitHash,
        input.branchName,
        Date.now(),
        input.linesAdded,
        input.linesDeleted,
        input.tabLinesAdded ?? 0,
        input.tabLinesDeleted ?? 0,
        input.composerLinesAdded ?? 0,
        input.composerLinesDeleted ?? 0,
        input.humanLinesAdded ?? 0,
        input.humanLinesDeleted ?? 0,
        input.blankLinesAdded ?? 0,
        input.blankLinesDeleted ?? 0,
        input.commitMessage ?? null,
        input.commitDate ?? null,
        input.v1AiPercentage ?? null,
        input.v2AiPercentage ?? null,
      );
  }

  upsertConversationSummary(input: ConversationSummaryInput): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO conversation_summaries (
          conversationId, title, tldr, overview, summaryBullets, model, mode, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.conversationId,
        input.title ?? null,
        input.tldr ?? null,
        input.overview ?? null,
        input.summaryBullets ? JSON.stringify(input.summaryBullets) : null,
        input.model ?? null,
        input.mode ?? null,
        Date.now(),
      );
  }

  trackFileContent(gitPath: string, content: string, meta?: { conversationId?: string; model?: string; fileExtension?: string }): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO tracked_file_content (gitPath, content, conversationId, model, fileExtension, createdAt)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(gitPath, content, meta?.conversationId ?? null, meta?.model ?? null, meta?.fileExtension ?? null, Date.now());
  }

  recordDeletedFile(gitPath: string, meta?: { composerId?: string; conversationId?: string; model?: string }): void {
    this.db
      .prepare(
        `INSERT INTO ai_deleted_files (gitPath, composerId, conversationId, model, deletedAt)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(gitPath, meta?.composerId ?? null, meta?.conversationId ?? null, meta?.model ?? null, Date.now());
  }

  recordEditOutcome(modelFamily: string, toolName: string, ok: boolean): void {
    this.db
      .prepare(
        `INSERT INTO edit_tool_outcomes (modelFamily, toolName, successCount, failureCount, updatedAt)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(modelFamily, toolName) DO UPDATE SET
           successCount = edit_tool_outcomes.successCount + excluded.successCount,
           failureCount = edit_tool_outcomes.failureCount + excluded.failureCount,
           updatedAt = excluded.updatedAt`,
      )
      .run(modelFamily, toolName, ok ? 1 : 0, ok ? 0 : 1, Date.now());
  }

  recordVerificationRun(input: VerificationRunInput): void {
    this.db
      .prepare(
        `INSERT INTO verification_runs (sessionId, kind, passed, durationMs, summary, createdAt)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(input.sessionId ?? null, input.kind, input.passed ? 1 : 0, input.durationMs, input.summary ?? null, Date.now());
  }

  getSummaryStats(): {
    codeHashes: number;
    scoredCommits: number;
    conversationSummaries: number;
    verificationRuns: number;
    editOutcomes: Array<{ modelFamily: string; toolName: string; successCount: number; failureCount: number }>;
  } {
    const count = (table: string): number =>
      (this.db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number } | undefined)?.c ?? 0;
    const editOutcomes = this.db
      .prepare(`SELECT modelFamily, toolName, successCount, failureCount FROM edit_tool_outcomes ORDER BY updatedAt DESC`)
      .all() as Array<{ modelFamily: string; toolName: string; successCount: number; failureCount: number }>;
    return {
      codeHashes: count("ai_code_hashes"),
      scoredCommits: count("scored_commits"),
      conversationSummaries: count("conversation_summaries"),
      verificationRuns: count("verification_runs"),
      editOutcomes,
    };
  }

  close(): void {
    this.db.close();
  }
}

let sharedStore: AiTrackingStore | null = null;
let sharedStoreDir: string | null = null;

export function getAiTrackingStore(): AiTrackingStore {
  const dir = aiTrackingDir();
  if (!sharedStore || sharedStoreDir !== dir) {
    sharedStore?.close();
    sharedStore = new AiTrackingStore(join(dir, "ai-code-tracking.sqlite"));
    sharedStoreDir = dir;
  }
  return sharedStore;
}

export function resetAiTrackingStoreForTests(): void {
  sharedStore?.close();
  sharedStore = null;
  sharedStoreDir = null;
}

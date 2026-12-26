/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import type { SqliteDriver } from "./driver";

export type DiscoveryRunStatus =
  | "queued"
  | "running"
  | "finalizing"
  | "complete"
  | "partial"
  | "failed"
  | "cancelled";

export type DiscoveryDirState =
  | "queued"
  | "processing"
  | "done"
  | "excluded_by_policy"
  | "inaccessible"
  | "failed";

export type FileDiscoveryState = "discovered" | "ignored" | "excluded_by_policy" | "inaccessible" | "deleted";
export type FileSearchState = "not_applicable" | "pending" | "indexed" | "live_only" | "failed";
export type FileSemanticState = "not_applicable" | "pending" | "embedded" | "partial" | "incompatible" | "failed";

export interface DiscoveryRunRecord {
  runId: string;
  rootKey: string;
  generation: number;
  status: DiscoveryRunStatus;
  startedAt: number;
  completedAt: number | null;
  errorCode: string | null;
}

export interface DiscoveryDirRecord {
  dirId: string;
  rootKey: string;
  runId: string;
  generation: number;
  canonicalRel: string;
  canonicalTarget: string;
  platformPathKey: string;
  state: DiscoveryDirState;
  leaseOwner: string | null;
  leaseExpiresAt: number | null;
  lastHeartbeatAt: number | null;
  attemptCount: number;
  nextRetryAt: number;
  lastError: string | null;
}

export interface FileStateInput {
  relPath: string;
  rawNameB64?: string | null;
  discoveryState: FileDiscoveryState;
  searchState?: FileSearchState;
  semanticState?: FileSemanticState;
  sizeBytes?: number;
  mtimeMs?: number;
  contentSha256?: string | null;
  eligibleChunks?: number;
  embeddedChunks?: number;
  failedChunks?: number;
  lastAccessError?: string | null;
}

export interface FileStateRecord {
  rootKey: string;
  relPath: string;
  rawNameB64: string | null;
  discoveryState: FileDiscoveryState;
  searchState: FileSearchState;
  semanticState: FileSemanticState;
  lastSeenGen: number;
  sizeBytes: number;
  mtimeMs: number;
  contentSha256: string | null;
  eligibleChunks: number;
  embeddedChunks: number;
  failedChunks: number;
  lastVerifiedAt: number | null;
  verificationMethod: string | null;
  verifiedContentHash: string | null;
  lastAccessError: string | null;
  updatedAt: number;
}

export interface DualCoverageSummary {
  rootKey: string;
  latestRun: DiscoveryRunRecord | null;
  dirCounts: Record<DiscoveryDirState, number>;
  searchCoverage: {
    eligibleSearchFiles: number;
    indexedFiles: number;
    liveOnlyFiles: number;
    liveOnlyWithRouteFiles: number;
    verifiedLiveReadFiles: number;
    pendingFiles: number;
    failedFiles: number;
    inaccessibleFiles: number;
    ignoredFiles: number;
    excludedByPolicyFiles: number;
    deletedFiles: number;
    discoveryComplete: boolean;
    indexedSearchRatio: number;
    liveRouteCoverageRatio: number;
    verifiedSearchCoverageRatio: number;
    ratio: number;
    completeness: "complete" | "partial" | "degraded";
  };
  semanticIndexCoverage: {
    eligibleFiles: number;
    fullyEmbeddedFiles: number;
    partialFiles: number;
    pendingFiles: number;
    incompatibleFiles: number;
    failedFiles: number;
    liveOnlyWithoutEmbeddings: number;
    eligibleChunks: number;
    embeddedChunks: number;
    pendingChunks: number;
    failedChunks: number;
    chunkCoverageRatio: number;
    fullyEmbeddedFileRatio: number;
    completeness: "empty_scope" | "not_indexed" | "partial" | "degraded" | "complete";
  };
}

interface RawDirRow {
  dir_id: string;
  root_key: string;
  run_id: string;
  generation: number;
  canonical_rel: string;
  canonical_target: string;
  platform_path_key: string;
  state: DiscoveryDirState;
  lease_owner: string | null;
  lease_expires_at: number | null;
  last_heartbeat_at: number | null;
  attempt_count: number;
  next_retry_at: number;
  last_error: string | null;
}

function mapDirRow(row: RawDirRow): DiscoveryDirRecord {
  return {
    dirId: row.dir_id,
    rootKey: row.root_key,
    runId: row.run_id,
    generation: row.generation,
    canonicalRel: row.canonical_rel,
    canonicalTarget: row.canonical_target,
    platformPathKey: row.platform_path_key,
    state: row.state,
    leaseOwner: row.lease_owner,
    leaseExpiresAt: row.lease_expires_at,
    lastHeartbeatAt: row.last_heartbeat_at,
    attemptCount: row.attempt_count,
    nextRetryAt: row.next_retry_at,
    lastError: row.last_error,
  };
}

function mapRunRow(row: {
  run_id: string;
  root_key: string;
  generation: number;
  status: DiscoveryRunStatus;
  started_at: number;
  completed_at: number | null;
  error_code: string | null;
}): DiscoveryRunRecord {
  return {
    runId: row.run_id,
    rootKey: row.root_key,
    generation: row.generation,
    status: row.status,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    errorCode: row.error_code,
  };
}

function isUnderSubtreePrefix(relPath: string, prefix: string): boolean {
  if (prefix === "") return true;
  return relPath === prefix || relPath.startsWith(`${prefix}/`);
}

export class CodebaseDiscoveryStore {
  constructor(private readonly driver: SqliteDriver) {}

  /**
   * Starts a fresh discovery generation or resumes the active incomplete generation idempotently.
   * Uses BEGIN IMMEDIATE via runExclusive so concurrent callers never double-create a generation.
   */
  async startOrResumeRun(input: {
    rootKey: string;
    canonicalTarget: string;
    platformPathKey: string;
    fsIdentityKey: string;
    resumeIncomplete?: boolean;
    nowMs?: number;
  }): Promise<{ run: DiscoveryRunRecord; resumed: boolean }> {
    const now = input.nowMs ?? Date.now();
    const resume = input.resumeIncomplete !== false;

    return this.driver.runExclusive((database) => {
      const latest = database
        .prepare(
          `SELECT run_id, root_key, generation, status, started_at, completed_at, error_code
           FROM codebase_discovery_runs
           WHERE root_key = ?
           ORDER BY generation DESC
           LIMIT 1`,
        )
        .get(input.rootKey) as
        | {
            run_id: string;
            root_key: string;
            generation: number;
            status: DiscoveryRunStatus;
            started_at: number;
            completed_at: number | null;
            error_code: string | null;
          }
        | undefined;

      if (resume && latest && (latest.status === "queued" || latest.status === "running")) {
        if (latest.status === "queued") {
          database
            .prepare("UPDATE codebase_discovery_runs SET status = 'running' WHERE run_id = ?")
            .run(latest.run_id);
          latest.status = "running";
        }
        return { run: mapRunRow(latest), resumed: true };
      }

      if (!resume && latest && (latest.status === "queued" || latest.status === "running")) {
        database
          .prepare("UPDATE codebase_discovery_runs SET status = 'cancelled', completed_at = ? WHERE run_id = ?")
          .run(now, latest.run_id);
      }

      const nextGen = (latest?.generation ?? 0) + 1;
      const runId = randomUUID();
      database
        .prepare(
          `INSERT INTO codebase_discovery_runs(run_id, root_key, generation, status, started_at)
           VALUES (?, ?, ?, 'running', ?)`,
        )
        .run(runId, input.rootKey, nextGen, now);

      database
        .prepare(
          `INSERT OR IGNORE INTO codebase_visited_targets(root_key, generation, fs_identity_key, canonical_target)
           VALUES (?, ?, ?, ?)`,
        )
        .run(input.rootKey, nextGen, input.fsIdentityKey, input.canonicalTarget);

      database
        .prepare(
          `INSERT OR IGNORE INTO codebase_discovery_dirs(
             dir_id, root_key, run_id, generation, canonical_rel, canonical_target, platform_path_key,
             state, attempt_count, next_retry_at
           ) VALUES (?, ?, ?, ?, '', ?, ?, 'queued', 0, 0)`,
        )
        .run(randomUUID(), input.rootKey, runId, nextGen, input.canonicalTarget, input.platformPathKey);

      return {
        run: {
          runId,
          rootKey: input.rootKey,
          generation: nextGen,
          status: "running",
          startedAt: now,
          completedAt: null,
          errorCode: null,
        },
        resumed: false,
      };
    });
  }

  /**
   * Atomically claims a bounded batch of queued or lease-expired directories.
   * Does NOT use UPDATE ... LIMIT (unsupported without SQLITE_ENABLE_UPDATE_DELETE_LIMIT) and
   * deterministically sorts returned rows after RETURNING.
   */
  claimDirectoryBatch(input: {
    rootKey: string;
    generation: number;
    leaseOwner: string;
    leaseTtlMs: number;
    batchSize?: number;
    nowMs?: number;
  }): Promise<DiscoveryDirRecord[]> {
    const now = input.nowMs ?? Date.now();
    const expiresAt = now + Math.max(100, input.leaseTtlMs);
    const limit = Math.max(1, Math.min(64, input.batchSize ?? 16));

    return this.driver.runExclusive((database) => {
      const candidateRows = database
        .prepare(
          `SELECT dir_id
           FROM codebase_discovery_dirs
           WHERE root_key = ? AND generation = ?
             AND (
               (state = 'queued' AND next_retry_at <= ?)
               OR (state = 'processing' AND lease_expires_at <= ?)
             )
           ORDER BY attempt_count ASC, canonical_rel ASC, dir_id ASC
           LIMIT ?`,
        )
        .all(input.rootKey, input.generation, now, now, limit) as Array<{ dir_id: string }>;

      if (candidateRows.length === 0) return [];
      const ids = candidateRows.map((r) => r.dir_id);
      const placeholders = ids.map(() => "?").join(", ");

      const claimed = database
        .prepare(
          `UPDATE codebase_discovery_dirs
           SET state = 'processing',
               lease_owner = ?,
               lease_expires_at = ?,
               last_heartbeat_at = ?,
               attempt_count = attempt_count + 1
           WHERE dir_id IN (${placeholders})
             AND (
               (state = 'queued' AND next_retry_at <= ?)
               OR (state = 'processing' AND lease_expires_at <= ?)
             )
           RETURNING dir_id, root_key, run_id, generation, canonical_rel, canonical_target, platform_path_key,
                     state, lease_owner, lease_expires_at, last_heartbeat_at, attempt_count, next_retry_at, last_error`,
        )
        .all(input.leaseOwner, expiresAt, now, ...ids, now, now) as unknown as RawDirRow[];

      claimed.sort((a, b) => a.canonical_rel.localeCompare(b.canonical_rel) || a.dir_id.localeCompare(b.dir_id));
      return claimed.map(mapDirRow);
    });
  }

  renewLeases(input: {
    dirIds: readonly string[];
    leaseOwner: string;
    leaseTtlMs: number;
    nowMs?: number;
  }): Promise<number> {
    if (input.dirIds.length === 0) return Promise.resolve(0);
    const now = input.nowMs ?? Date.now();
    const expiresAt = now + Math.max(100, input.leaseTtlMs);
    const placeholders = input.dirIds.map(() => "?").join(", ");

    return this.driver.runExclusive((database) => {
      const res = database
        .prepare(
          `UPDATE codebase_discovery_dirs
           SET lease_expires_at = ?, last_heartbeat_at = ?
           WHERE dir_id IN (${placeholders})
             AND lease_owner = ?
             AND state = 'processing'`,
        )
        .run(expiresAt, now, ...input.dirIds, input.leaseOwner);
      return Number(res.changes ?? 0);
    });
  }

  enqueueVisitedTargetsAndDirs(input: {
    rootKey: string;
    runId: string;
    generation: number;
    dirs: ReadonlyArray<{
      canonicalRel: string;
      canonicalTarget: string;
      platformPathKey: string;
      fsIdentityKey: string;
      initialState?: "queued" | "excluded_by_policy" | "inaccessible";
      lastError?: string | null;
    }>;
  }): Promise<{ enqueued: number; dedupedCycles: number }> {
    if (input.dirs.length === 0) return Promise.resolve({ enqueued: 0, dedupedCycles: 0 });
    return this.driver.runExclusive((database) => {
      const insVisited = database.prepare(
        `INSERT OR IGNORE INTO codebase_visited_targets(root_key, generation, fs_identity_key, canonical_target)
         VALUES (?, ?, ?, ?)`,
      );
      const insDir = database.prepare(
        `INSERT INTO codebase_discovery_dirs(
           dir_id, root_key, run_id, generation, canonical_rel, canonical_target, platform_path_key,
           state, attempt_count, next_retry_at, last_error
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)
         ON CONFLICT(root_key, generation, platform_path_key) DO NOTHING`,
      );

      let enqueued = 0;
      let dedupedCycles = 0;
      for (const dir of input.dirs) {
        const initState = dir.initialState ?? "queued";
        if (initState === "queued") {
          const visitRes = insVisited.run(input.rootKey, input.generation, dir.fsIdentityKey, dir.canonicalTarget);
          if (Number(visitRes.changes ?? 0) === 0) {
            dedupedCycles += 1;
            continue;
          }
        }
        const dirRes = insDir.run(
          randomUUID(),
          input.rootKey,
          input.runId,
          input.generation,
          dir.canonicalRel,
          dir.canonicalTarget,
          dir.platformPathKey,
          initState,
          dir.lastError ?? null,
        );
        if (Number(dirRes.changes ?? 0) > 0) {
          enqueued += 1;
        }
      }
      return { enqueued, dedupedCycles };
    });
  }

  completeClaimedDirectory(input: {
    dirId: string;
    leaseOwner: string;
    outcome: "done" | "excluded_by_policy" | "inaccessible" | "transient_error";
    errorMessage?: string | null;
    maxAttempts?: number;
    backoffBaseMs?: number;
    nowMs?: number;
  }): Promise<{ committed: boolean; finalState?: DiscoveryDirState }> {
    const now = input.nowMs ?? Date.now();
    const maxAttempts = Math.max(1, input.maxAttempts ?? 3);
    const backoffBaseMs = Math.max(50, input.backoffBaseMs ?? 200);

    return this.driver.runExclusive((database) => {
      const row = database
        .prepare("SELECT state, lease_owner, attempt_count FROM codebase_discovery_dirs WHERE dir_id = ?")
        .get(input.dirId) as { state: DiscoveryDirState; lease_owner: string | null; attempt_count: number } | undefined;

      if (!row || row.state !== "processing" || row.lease_owner !== input.leaseOwner) {
        return { committed: false };
      }

      if (input.outcome === "transient_error") {
        if (row.attempt_count >= maxAttempts) {
          database
            .prepare(
              `UPDATE codebase_discovery_dirs
               SET state = 'failed', lease_owner = NULL, lease_expires_at = NULL, last_error = ?
               WHERE dir_id = ? AND lease_owner = ? AND state = 'processing'`,
            )
            .run(input.errorMessage ?? "max retries exhausted", input.dirId, input.leaseOwner);
          return { committed: true, finalState: "failed" };
        }
        const delay = backoffBaseMs * Math.pow(2, Math.max(0, row.attempt_count - 1));
        database
          .prepare(
            `UPDATE codebase_discovery_dirs
             SET state = 'queued', lease_owner = NULL, lease_expires_at = NULL, next_retry_at = ?, last_error = ?
             WHERE dir_id = ? AND lease_owner = ? AND state = 'processing'`,
          )
          .run(now + delay, input.errorMessage ?? null, input.dirId, input.leaseOwner);
        return { committed: true, finalState: "queued" };
      }

      database
        .prepare(
          `UPDATE codebase_discovery_dirs
           SET state = ?, lease_owner = NULL, lease_expires_at = NULL, last_error = ?
           WHERE dir_id = ? AND lease_owner = ? AND state = 'processing'`,
        )
        .run(input.outcome, input.errorMessage ?? null, input.dirId, input.leaseOwner);
      return { committed: true, finalState: input.outcome };
    });
  }

  releaseLeasesOnCancel(input: {
    runId: string;
    leaseOwner: string;
    nowMs?: number;
  }): Promise<number> {
    const now = input.nowMs ?? Date.now();
    return this.driver.runExclusive((database) => {
      const released = database
        .prepare(
          `UPDATE codebase_discovery_dirs
           SET state = 'queued',
               lease_owner = NULL,
               lease_expires_at = NULL,
               attempt_count = MAX(0, attempt_count - 1)
           WHERE run_id = ? AND lease_owner = ? AND state = 'processing'`,
        )
        .run(input.runId, input.leaseOwner);
      database
        .prepare(
          `UPDATE codebase_discovery_runs
           SET status = 'cancelled', completed_at = ?, error_code = 'cancelled'
           WHERE run_id = ? AND status IN ('queued', 'running')`,
        )
        .run(now, input.runId);
      return Number(released.changes ?? 0);
    });
  }

  /**
   * Registers or refreshes discovered file entries without overwriting independent
   * valid search/semantic index states when mtime/size remain unchanged.
   */
  upsertDiscoveredFilesBatch(input: {
    rootKey: string;
    generation: number;
    files: readonly FileStateInput[];
    nowMs?: number;
  }): Promise<void> {
    if (input.files.length === 0) return Promise.resolve();
    const now = input.nowMs ?? Date.now();

    return this.driver.runExclusive((database) => {
      const stmt = database.prepare(
        `INSERT INTO codebase_file_states(
           root_key, rel_path, raw_name_b64, discovery_state, search_state, semantic_state,
           last_seen_gen, size_bytes, mtime_ms, content_sha256,
           eligible_chunks, embedded_chunks, failed_chunks, last_access_error, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(root_key, rel_path) DO UPDATE SET
           raw_name_b64 = excluded.raw_name_b64,
           discovery_state = excluded.discovery_state,
           last_seen_gen = excluded.last_seen_gen,
           last_access_error = excluded.last_access_error,
           updated_at = excluded.updated_at,
           size_bytes = excluded.size_bytes,
           mtime_ms = excluded.mtime_ms,
           search_state = CASE
             WHEN excluded.discovery_state IN ('ignored', 'excluded_by_policy') THEN 'not_applicable'
             WHEN excluded.discovery_state = 'inaccessible' THEN codebase_file_states.search_state
             WHEN excluded.search_state = 'live_only' THEN 'live_only'
             WHEN codebase_file_states.search_state = 'indexed'
               AND codebase_file_states.mtime_ms = excluded.mtime_ms
               AND codebase_file_states.size_bytes = excluded.size_bytes
               AND (excluded.content_sha256 IS NULL OR codebase_file_states.content_sha256 = excluded.content_sha256)
               THEN 'indexed'
             WHEN codebase_file_states.search_state = 'indexed' THEN 'pending'
             ELSE excluded.search_state
           END,
           semantic_state = CASE
             WHEN excluded.discovery_state IN ('ignored', 'excluded_by_policy') THEN 'not_applicable'
             WHEN excluded.discovery_state = 'inaccessible' THEN codebase_file_states.semantic_state
             WHEN codebase_file_states.semantic_state IN ('embedded', 'partial')
               AND codebase_file_states.mtime_ms = excluded.mtime_ms
               AND codebase_file_states.size_bytes = excluded.size_bytes
               AND (excluded.content_sha256 IS NULL OR codebase_file_states.content_sha256 = excluded.content_sha256)
               THEN codebase_file_states.semantic_state
             WHEN codebase_file_states.semantic_state IN ('embedded', 'partial') THEN 'pending'
             ELSE COALESCE(excluded.semantic_state, codebase_file_states.semantic_state)
           END,
           verified_content_hash = CASE
             WHEN codebase_file_states.mtime_ms = excluded.mtime_ms
               AND codebase_file_states.size_bytes = excluded.size_bytes
               AND excluded.last_access_error IS NULL
               THEN codebase_file_states.verified_content_hash
             ELSE NULL
           END`,
      );

      for (const file of input.files) {
        const defaultSearch: FileSearchState =
          file.discoveryState === "ignored" || file.discoveryState === "excluded_by_policy"
            ? "not_applicable"
            : file.searchState ?? "pending";
        const defaultSemantic: FileSemanticState =
          file.discoveryState === "ignored" || file.discoveryState === "excluded_by_policy" || defaultSearch === "live_only"
            ? "not_applicable"
            : file.semanticState ?? "pending";
        stmt.run(
          input.rootKey,
          file.relPath,
          file.rawNameB64 ?? null,
          file.discoveryState,
          defaultSearch,
          defaultSemantic,
          input.generation,
          file.sizeBytes ?? 0,
          file.mtimeMs ?? 0,
          file.contentSha256 ?? null,
          file.eligibleChunks ?? 0,
          file.embeddedChunks ?? 0,
          file.failedChunks ?? 0,
          file.lastAccessError ?? null,
          now,
        );
      }
    });
  }

  /**
   * Keyset-paginated reader for files needing lexical/AST indexing without loading full-repo sets in RAM.
   */
  listFilesNeedingIndexBatch(input: {
    rootKey: string;
    afterRelPath?: string;
    limit?: number;
    force?: boolean;
  }): Array<{
    relPath: string;
    rawNameB64: string | null;
    mtimeMs: number;
    sizeBytes: number;
    contentSha256: string | null;
    searchState: FileSearchState;
    semanticState: FileSemanticState;
  }> {
    const limit = Math.max(1, Math.min(500, input.limit ?? 128));
    const after = input.afterRelPath ?? "";
    const stateFilter = input.force
      ? "search_state IN ('pending', 'indexed', 'failed')"
      : "(search_state = 'pending' OR semantic_state IN ('pending', 'incompatible'))";
    const rows = this.driver.database
      .prepare(
        `SELECT rel_path, raw_name_b64, mtime_ms, size_bytes, content_sha256, search_state, semantic_state
         FROM codebase_file_states
         WHERE root_key = ?
           AND discovery_state = 'discovered'
           AND ${stateFilter}
           AND rel_path > ?
         ORDER BY rel_path ASC
         LIMIT ?`,
      )
      .all(input.rootKey, after, limit) as Array<{
      rel_path: string;
      raw_name_b64: string | null;
      mtime_ms: number;
      size_bytes: number;
      content_sha256: string | null;
      search_state: FileSearchState;
      semantic_state: FileSemanticState;
    }>;

    return rows.map((r) => ({
      relPath: r.rel_path,
      rawNameB64: r.raw_name_b64,
      mtimeMs: r.mtime_ms,
      sizeBytes: r.size_bytes,
      contentSha256: r.content_sha256,
      searchState: r.search_state,
      semanticState: r.semantic_state,
    }));
  }

  markFileIndexOutcomesBatch(input: {
    rootKey: string;
    outcomes: ReadonlyArray<{
      relPath: string;
      searchState?: FileSearchState;
      semanticState?: FileSemanticState;
      contentSha256?: string;
      eligibleChunks?: number;
      embeddedChunks?: number;
      failedChunks?: number;
      verificationMethod?: string;
      lastAccessError?: string | null;
    }>;
    nowMs?: number;
  }): Promise<void> {
    if (input.outcomes.length === 0) return Promise.resolve();
    const now = input.nowMs ?? Date.now();
    return this.driver.runExclusive((database) => {
      const stmt = database.prepare(
        `UPDATE codebase_file_states
         SET search_state = COALESCE(?, search_state),
             semantic_state = COALESCE(?, semantic_state),
             content_sha256 = COALESCE(?, content_sha256),
             eligible_chunks = COALESCE(?, eligible_chunks),
             embedded_chunks = COALESCE(?, embedded_chunks),
             failed_chunks = COALESCE(?, failed_chunks),
             last_verified_at = CASE WHEN ? IS NOT NULL THEN ? ELSE last_verified_at END,
             verification_method = COALESCE(?, verification_method),
             verified_content_hash = CASE WHEN ? IS NOT NULL THEN COALESCE(?, content_sha256) ELSE verified_content_hash END,
             last_access_error = ?,
             updated_at = ?
         WHERE root_key = ? AND rel_path = ?`,
      );
      for (const item of input.outcomes) {
        stmt.run(
          item.searchState ?? null,
          item.semanticState ?? null,
          item.contentSha256 ?? null,
          item.eligibleChunks ?? null,
          item.embeddedChunks ?? null,
          item.failedChunks ?? null,
          item.verificationMethod ?? null,
          now,
          item.verificationMethod ?? null,
          item.verificationMethod ?? null,
          item.contentSha256 ?? null,
          item.lastAccessError ?? null,
          now,
          input.rootKey,
          item.relPath,
        );
      }
    });
  }

  recordFileVerification(input: {
    rootKey: string;
    relPath: string;
    method: string;
    verifiedContentHash: string | null;
    errorCode?: string | null;
    nowMs?: number;
  }): Promise<void> {
    const now = input.nowMs ?? Date.now();
    return this.driver.runExclusive((database) => {
      if (input.errorCode) {
        database
          .prepare(
            `UPDATE codebase_file_states
             SET discovery_state = CASE WHEN ? IN ('EACCES', 'EPERM') THEN 'inaccessible' ELSE discovery_state END,
                 last_access_error = ?,
                 last_verified_at = ?,
                 verification_method = ?,
                 verified_content_hash = NULL,
                 updated_at = ?
             WHERE root_key = ? AND rel_path = ?`,
          )
          .run(input.errorCode, input.errorCode, now, input.method, now, input.rootKey, input.relPath);
      } else {
        database
          .prepare(
            `UPDATE codebase_file_states
             SET last_access_error = NULL,
                 last_verified_at = ?,
                 verification_method = ?,
                 verified_content_hash = ?,
                 updated_at = ?
             WHERE root_key = ? AND rel_path = ?`,
          )
          .run(now, input.method, input.verifiedContentHash, now, input.rootKey, input.relPath);
      }
    });
  }

  /**
   * Transitions discovery run lifecycle conservatively and executes deletion reconciliation
   * ONLY after a complete generation (0 queued, 0 processing, 0 failed subtrees) while preserving
   * files under excluded_by_policy or inaccessible subtrees.
   */
  finalizeDiscoveryGeneration(input: {
    rootKey: string;
    runId: string;
    generation: number;
    aborted?: boolean;
    errorCode?: string | null;
    nowMs?: number;
  }): Promise<{ status: DiscoveryRunStatus; deletedPaths: string[]; skippedProtectedCount: number }> {
    const now = input.nowMs ?? Date.now();
    return this.driver.runExclusive((database) => {
      const counts = database
        .prepare(
          `SELECT state, COUNT(*) AS cnt
           FROM codebase_discovery_dirs
           WHERE root_key = ? AND generation = ?
           GROUP BY state`,
        )
        .all(input.rootKey, input.generation) as Array<{ state: DiscoveryDirState; cnt: number }>;

      const map = new Map<DiscoveryDirState, number>(counts.map((c) => [c.state, Number(c.cnt)]));
      const queued = map.get("queued") ?? 0;
      const processing = map.get("processing") ?? 0;
      const failedDirs = map.get("failed") ?? 0;

      if (input.aborted) {
        database
          .prepare("UPDATE codebase_discovery_runs SET status = 'cancelled', completed_at = ?, error_code = ? WHERE run_id = ?")
          .run(now, input.errorCode ?? "cancelled", input.runId);
        return { status: "cancelled" as const, deletedPaths: [], skippedProtectedCount: 0 };
      }

      if (input.errorCode || queued > 0 || processing > 0 || failedDirs > 0) {
        const status: DiscoveryRunStatus = input.errorCode && queued === 0 && processing === 0 && failedDirs === 0 ? "failed" : "partial";
        database
          .prepare("UPDATE codebase_discovery_runs SET status = ?, completed_at = ?, error_code = ? WHERE run_id = ?")
          .run(status, now, input.errorCode ?? (failedDirs > 0 ? "subtree_failures" : "incomplete_queue"), input.runId);
        return { status, deletedPaths: [], skippedProtectedCount: 0 };
      }

      database
        .prepare("UPDATE codebase_discovery_runs SET status = 'finalizing' WHERE run_id = ?")
        .run(input.runId);

      const protectedPrefixes = (
        database
          .prepare(
            `SELECT canonical_rel
             FROM codebase_discovery_dirs
             WHERE root_key = ? AND generation = ? AND state IN ('excluded_by_policy', 'inaccessible', 'failed')`,
          )
          .all(input.rootKey, input.generation) as Array<{ canonical_rel: string }>
      ).map((r) => r.canonical_rel);

      const deletedPaths: string[] = [];
      let skippedProtectedCount = 0;
      let cursor = "";
      const markDeletedStmt = database.prepare(
        `UPDATE codebase_file_states
         SET discovery_state = 'deleted', updated_at = ?
         WHERE root_key = ? AND rel_path = ? AND discovery_state != 'deleted'`,
      );

      for (;;) {
        const staleRows = database
          .prepare(
            `SELECT rel_path
             FROM codebase_file_states
             WHERE root_key = ? AND discovery_state != 'deleted' AND last_seen_gen < ? AND rel_path > ?
             ORDER BY rel_path ASC
             LIMIT 500`,
          )
          .all(input.rootKey, input.generation, cursor) as Array<{ rel_path: string }>;

        if (staleRows.length === 0) break;
        for (const row of staleRows) {
          cursor = row.rel_path;
          if (protectedPrefixes.some((p) => isUnderSubtreePrefix(row.rel_path, p))) {
            skippedProtectedCount += 1;
            continue;
          }
          markDeletedStmt.run(now, input.rootKey, row.rel_path);
          deletedPaths.push(row.rel_path);
        }
      }

      database
        .prepare("UPDATE codebase_discovery_runs SET status = 'complete', completed_at = ?, error_code = NULL WHERE run_id = ?")
        .run(now, input.runId);

      return { status: "complete" as const, deletedPaths, skippedProtectedCount };
    });
  }

  listFileStatesPaginated(input: {
    rootKey: string;
    discoveryState?: FileDiscoveryState;
    searchState?: FileSearchState;
    semanticState?: FileSemanticState;
    afterRelPath?: string;
    limit?: number;
  }): { items: FileStateRecord[]; nextCursor: string | null; hasMore: boolean } {
    const limit = Math.max(1, Math.min(500, input.limit ?? 100));
    const clauses: string[] = ["root_key = ?", "rel_path > ?"];
    const params: Array<string | number> = [input.rootKey, input.afterRelPath ?? ""];

    if (input.discoveryState) {
      clauses.push("discovery_state = ?");
      params.push(input.discoveryState);
    }
    if (input.searchState) {
      clauses.push("search_state = ?");
      params.push(input.searchState);
    }
    if (input.semanticState) {
      clauses.push("semantic_state = ?");
      params.push(input.semanticState);
    }
    params.push(limit + 1);

    const rows = this.driver.database
      .prepare(
        `SELECT *
         FROM codebase_file_states
         WHERE ${clauses.join(" AND ")}
         ORDER BY rel_path ASC
         LIMIT ?`,
      )
      .all(...params) as Array<{
      root_key: string;
      rel_path: string;
      raw_name_b64: string | null;
      discovery_state: FileDiscoveryState;
      search_state: FileSearchState;
      semantic_state: FileSemanticState;
      last_seen_gen: number;
      size_bytes: number;
      mtime_ms: number;
      content_sha256: string | null;
      eligible_chunks: number;
      embedded_chunks: number;
      failed_chunks: number;
      last_verified_at: number | null;
      verification_method: string | null;
      verified_content_hash: string | null;
      last_access_error: string | null;
      updated_at: number;
    }>;

    const hasMore = rows.length > limit;
    const sliced = hasMore ? rows.slice(0, limit) : rows;
    const items: FileStateRecord[] = sliced.map((r) => ({
      rootKey: r.root_key,
      relPath: r.rel_path,
      rawNameB64: r.raw_name_b64,
      discoveryState: r.discovery_state,
      searchState: r.search_state,
      semanticState: r.semantic_state,
      lastSeenGen: r.last_seen_gen,
      sizeBytes: r.size_bytes,
      mtimeMs: r.mtime_ms,
      contentSha256: r.content_sha256,
      eligibleChunks: r.eligible_chunks,
      embeddedChunks: r.embedded_chunks,
      failedChunks: r.failed_chunks,
      lastVerifiedAt: r.last_verified_at,
      verificationMethod: r.verification_method,
      verifiedContentHash: r.verified_content_hash,
      lastAccessError: r.last_access_error,
      updatedAt: r.updated_at,
    }));

    return {
      items,
      nextCursor: hasMore && items.length > 0 ? items[items.length - 1]!.relPath : null,
      hasMore,
    };
  }

  getCoverageSummary(input: {
    rootKey: string;
    hasLiveRouteEngine?: boolean;
    verificationTtlMs?: number;
    nowMs?: number;
  }): DualCoverageSummary {
    const now = input.nowMs ?? Date.now();
    const ttlMs = input.verificationTtlMs ?? 300_000;
    const hasRoute = input.hasLiveRouteEngine !== false;

    const latestRunRow = this.driver.database
      .prepare(
        `SELECT run_id, root_key, generation, status, started_at, completed_at, error_code
         FROM codebase_discovery_runs
         WHERE root_key = ?
         ORDER BY generation DESC
         LIMIT 1`,
      )
      .get(input.rootKey) as
      | {
          run_id: string;
          root_key: string;
          generation: number;
          status: DiscoveryRunStatus;
          started_at: number;
          completed_at: number | null;
          error_code: string | null;
        }
      | undefined;

    const dirCounts: Record<DiscoveryDirState, number> = {
      queued: 0,
      processing: 0,
      done: 0,
      excluded_by_policy: 0,
      inaccessible: 0,
      failed: 0,
    };
    if (latestRunRow) {
      const dirRows = this.driver.database
        .prepare(
          `SELECT state, COUNT(*) AS cnt
           FROM codebase_discovery_dirs
           WHERE root_key = ? AND generation = ?
           GROUP BY state`,
        )
        .all(input.rootKey, latestRunRow.generation) as Array<{ state: DiscoveryDirState; cnt: number }>;
      for (const r of dirRows) {
        dirCounts[r.state] = Number(r.cnt ?? 0);
      }
    }

    const agg = this.driver.database
      .prepare(
        `SELECT
           SUM(CASE WHEN discovery_state IN ('discovered', 'inaccessible') THEN 1 ELSE 0 END) AS eligible_search,
           SUM(CASE WHEN discovery_state = 'discovered' AND search_state = 'indexed' THEN 1 ELSE 0 END) AS indexed_files,
           SUM(CASE WHEN discovery_state = 'discovered' AND search_state = 'live_only' THEN 1 ELSE 0 END) AS live_only_files,
           SUM(CASE WHEN discovery_state = 'discovered' AND search_state = 'live_only'
                     AND last_verified_at IS NOT NULL
                     AND last_access_error IS NULL
                     AND verified_content_hash IS NOT NULL
                     AND (? <= 0 OR (? - last_verified_at) <= ?)
                     AND verified_content_hash = COALESCE(content_sha256, printf('%d:%d', mtime_ms, size_bytes))
                    THEN 1 ELSE 0 END) AS verified_live_files,
           SUM(CASE WHEN discovery_state = 'discovered' AND search_state = 'pending' THEN 1 ELSE 0 END) AS pending_search,
           SUM(CASE WHEN discovery_state = 'discovered' AND search_state = 'failed' THEN 1 ELSE 0 END) AS failed_search,
           SUM(CASE WHEN discovery_state = 'inaccessible' THEN 1 ELSE 0 END) AS inaccessible_files,
           SUM(CASE WHEN discovery_state = 'ignored' THEN 1 ELSE 0 END) AS ignored_files,
           SUM(CASE WHEN discovery_state = 'excluded_by_policy' THEN 1 ELSE 0 END) AS excluded_files,
           SUM(CASE WHEN discovery_state = 'deleted' THEN 1 ELSE 0 END) AS deleted_files,
           SUM(CASE WHEN discovery_state = 'discovered' AND semantic_state != 'not_applicable' THEN 1 ELSE 0 END) AS eligible_sem_files,
           SUM(CASE WHEN discovery_state = 'discovered' AND semantic_state = 'embedded' THEN 1 ELSE 0 END) AS embedded_sem_files,
           SUM(CASE WHEN discovery_state = 'discovered' AND semantic_state = 'partial' THEN 1 ELSE 0 END) AS partial_sem_files,
           SUM(CASE WHEN discovery_state = 'discovered' AND semantic_state = 'pending' THEN 1 ELSE 0 END) AS pending_sem_files,
           SUM(CASE WHEN discovery_state = 'discovered' AND semantic_state = 'incompatible' THEN 1 ELSE 0 END) AS incompatible_sem_files,
           SUM(CASE WHEN discovery_state = 'discovered' AND semantic_state = 'failed' THEN 1 ELSE 0 END) AS failed_sem_files,
           SUM(CASE WHEN discovery_state = 'discovered' AND search_state = 'live_only' AND semantic_state != 'embedded' THEN 1 ELSE 0 END) AS live_only_no_emb,
           SUM(CASE WHEN discovery_state = 'discovered' AND semantic_state != 'not_applicable' THEN eligible_chunks ELSE 0 END) AS eligible_chunks,
           SUM(CASE WHEN discovery_state = 'discovered' AND semantic_state != 'not_applicable' THEN embedded_chunks ELSE 0 END) AS embedded_chunks,
           SUM(CASE WHEN discovery_state = 'discovered' AND semantic_state != 'not_applicable' THEN failed_chunks ELSE 0 END) AS failed_chunks,
           SUM(CASE WHEN discovery_state = 'discovered' AND semantic_state != 'not_applicable'
                     THEN MAX(0, eligible_chunks - embedded_chunks - failed_chunks) ELSE 0 END) AS pending_chunks
         FROM codebase_file_states
         WHERE root_key = ?`,
      )
      .get(ttlMs, now, ttlMs, input.rootKey) as Record<string, number | null> | undefined;

    const num = (k: string): number => Number(agg?.[k] ?? 0);
    const eligibleSearchFiles = num("eligible_search");
    const indexedFiles = num("indexed_files");
    const liveOnlyFiles = num("live_only_files");
    const liveOnlyWithRouteFiles = hasRoute ? liveOnlyFiles : 0;
    const verifiedLiveReadFiles = num("verified_live_files");
    const pendingFiles = num("pending_search");
    const failedFiles = num("failed_search");
    const inaccessibleFiles = num("inaccessible_files");
    const ignoredFiles = num("ignored_files");
    const excludedByPolicyFiles = num("excluded_files");
    const deletedFiles = num("deleted_files");

    const indexedSearchRatio = eligibleSearchFiles > 0 ? indexedFiles / eligibleSearchFiles : 0;
    const liveRouteCoverageRatio =
      eligibleSearchFiles > 0 ? (indexedFiles + liveOnlyWithRouteFiles) / eligibleSearchFiles : 0;
    const verifiedSearchCoverageRatio =
      eligibleSearchFiles > 0 ? (indexedFiles + verifiedLiveReadFiles) / eligibleSearchFiles : 0;

    const latestRun = latestRunRow ? mapRunRow(latestRunRow) : null;
    const discoveryComplete = latestRun?.status === "complete";
    let searchCompleteness: "complete" | "partial" | "degraded";
    if (
      failedFiles > 0 ||
      inaccessibleFiles > 0 ||
      dirCounts.failed > 0 ||
      dirCounts.inaccessible > 0 ||
      latestRun?.status === "failed"
    ) {
      searchCompleteness = "degraded";
    } else if (
      discoveryComplete &&
      pendingFiles === 0 &&
      (eligibleSearchFiles === 0 || (indexedFiles + verifiedLiveReadFiles) === eligibleSearchFiles)
    ) {
      searchCompleteness = "complete";
    } else {
      searchCompleteness = "partial";
    }

    const eligibleSemFiles = num("eligible_sem_files");
    const fullyEmbeddedFiles = num("embedded_sem_files");
    const partialSemFiles = num("partial_sem_files");
    const pendingSemFiles = num("pending_sem_files");
    const incompatibleSemFiles = num("incompatible_sem_files");
    const failedSemFiles = num("failed_sem_files");
    const liveOnlyWithoutEmbeddings = num("live_only_no_emb");
    const eligibleChunks = num("eligible_chunks");
    const embeddedChunks = num("embedded_chunks");
    const failedChunks = num("failed_chunks");
    const pendingChunks = num("pending_chunks");

    const chunkCoverageRatio = eligibleChunks > 0 ? embeddedChunks / eligibleChunks : 0;
    const fullyEmbeddedFileRatio = eligibleSemFiles > 0 ? fullyEmbeddedFiles / eligibleSemFiles : 0;

    let semCompleteness: "empty_scope" | "not_indexed" | "partial" | "degraded" | "complete";
    if (eligibleSemFiles === 0) {
      semCompleteness = "empty_scope";
    } else if (failedSemFiles > 0 || failedChunks > 0) {
      semCompleteness = "degraded";
    } else if (embeddedChunks === 0 && fullyEmbeddedFiles === 0) {
      semCompleteness = "not_indexed";
    } else if (
      fullyEmbeddedFiles === eligibleSemFiles &&
      pendingSemFiles === 0 &&
      pendingChunks === 0 &&
      incompatibleSemFiles === 0
    ) {
      semCompleteness = "complete";
    } else {
      semCompleteness = "partial";
    }

    return {
      rootKey: input.rootKey,
      latestRun,
      dirCounts,
      searchCoverage: {
        eligibleSearchFiles,
        indexedFiles,
        liveOnlyFiles,
        liveOnlyWithRouteFiles,
        verifiedLiveReadFiles,
        pendingFiles,
        failedFiles,
        inaccessibleFiles,
        ignoredFiles,
        excludedByPolicyFiles,
        deletedFiles,
        discoveryComplete,
        indexedSearchRatio,
        liveRouteCoverageRatio,
        verifiedSearchCoverageRatio,
        ratio: verifiedSearchCoverageRatio,
        completeness: searchCompleteness,
      },
      semanticIndexCoverage: {
        eligibleFiles: eligibleSemFiles,
        fullyEmbeddedFiles,
        partialFiles: partialSemFiles,
        pendingFiles: pendingSemFiles,
        incompatibleFiles: incompatibleSemFiles,
        failedFiles: failedSemFiles,
        liveOnlyWithoutEmbeddings,
        eligibleChunks,
        embeddedChunks,
        pendingChunks,
        failedChunks,
        chunkCoverageRatio,
        fullyEmbeddedFileRatio,
        completeness: semCompleteness,
      },
    };
  }
}

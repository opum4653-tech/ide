/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { CodebaseEdgeKind } from "./codebaseStore";
import type { SqliteDriver } from "./driver";

export type ChunkEmbeddingStatus = "pending" | "embedded" | "incompatible" | "failed";

export interface EmbeddingCompatibilityProfile {
  modelId: string;
  modelRevision: string;
  dims: number;
  preprocessingFingerprint: string;
  chunkingVersion: number;
}

export interface SemanticQueryCoverage {
  mode: "exact_small" | "bounded_partial" | "empty";
  approximate: boolean;
  semanticPartial: boolean;
  examinedCandidates: number;
  eligibleCandidateEstimate: number;
  examinedRatio: number;
  continuationCursor: string | null;
  retrievalBudgetExhausted: boolean;
  incompatibleSkippedCount: number;
}

export interface RankedRepoMapSymbolSummary {
  file: string;
  name: string;
  kind: string;
  line: number;
  signature: string;
  rank: number;
}

export interface RankedRepoMapFileSummary {
  file: string;
  rank: number;
  symbols: RankedRepoMapSymbolSummary[];
}

export interface RankedRepoMapResult {
  files: RankedRepoMapFileSummary[];
  summaryText: string;
  totalIndexedFiles?: number;
}

export interface ArchitectureGraphNode {
  id: string;
  kind: "file" | "api_route" | "db_table" | "external_module";
  label: string;
  inDegree: number;
  outDegree: number;
  topSymbols: string[];
}

export interface ArchitectureGraphEdge {
  from: string;
  to: string;
  edgeKind: CodebaseEdgeKind;
  line: number;
  fromSymbol: string;
}

export interface ArchitectureGraphSlice {
  rootKey: string;
  nodes: ArchitectureGraphNode[];
  edges: ArchitectureGraphEdge[];
  truncated: boolean;
}

const compatColPresenceCache = new WeakMap<SqliteDriver, boolean>();
const fileStatesTableCache = new WeakMap<SqliteDriver, boolean>();

export function hasSemanticCompatColumns(driver: SqliteDriver): boolean {
  const cached = compatColPresenceCache.get(driver);
  if (cached !== undefined) return cached;
  const cols = driver.database.prepare("PRAGMA table_info(codebase_chunks)").all() as Array<{ name: string }>;
  const has = cols.some((c) => c.name === "embedding_model_id") && cols.some((c) => c.name === "embedding_dims");
  compatColPresenceCache.set(driver, has);
  return has;
}

function hasFileStatesTable(driver: SqliteDriver): boolean {
  const cached = fileStatesTableCache.get(driver);
  if (cached !== undefined) return cached;
  const row = driver.database
    .prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'codebase_file_states'")
    .get() as { ok?: number } | undefined;
  const has = Boolean(row?.ok);
  fileStatesTableCache.set(driver, has);
  return has;
}

export function resetCompatColumnCacheForTest(driver: SqliteDriver): void {
  compatColPresenceCache.delete(driver);
  fileStatesTableCache.delete(driver);
}

/**
 * Atomically marks vectors whose model/revision/dims/preprocessing/chunking mismatch `expected`
 * as `incompatible` without touching lexical `search_state` or `discovery_state`.
 */
export function invalidateIncompatibleChunks(
  driver: SqliteDriver,
  rootKey: string,
  expected: EmbeddingCompatibilityProfile,
): Promise<{ markedChunks: number; affectedFiles: number }> {
  if (!hasSemanticCompatColumns(driver)) {
    return Promise.resolve({ markedChunks: 0, affectedFiles: 0 });
  }
  const hasFileStates = hasFileStatesTable(driver);
  const now = Date.now();

  return driver.runExclusive((database) => {
    const mismatchPredicate = `
      root_key = ?
      AND vector_json IS NOT NULL
      AND embedding_status != 'incompatible'
      AND (
        embedding_model_id IS NULL OR embedding_model_id != ? OR
        embedding_model_revision IS NULL OR embedding_model_revision != ? OR
        embedding_dims IS NULL OR embedding_dims != ? OR
        preprocessing_fingerprint IS NULL OR preprocessing_fingerprint != ? OR
        chunking_version != ?
      )
    `;

    const affectedRows = database
      .prepare(`SELECT DISTINCT rel_path FROM codebase_chunks WHERE ${mismatchPredicate}`)
      .all(
        rootKey,
        expected.modelId,
        expected.modelRevision,
        expected.dims,
        expected.preprocessingFingerprint,
        expected.chunkingVersion,
      ) as Array<{ rel_path: string }>;

    if (affectedRows.length === 0) {
      return { markedChunks: 0, affectedFiles: 0 };
    }

    const updateRes = database
      .prepare(`UPDATE codebase_chunks SET embedding_status = 'incompatible' WHERE ${mismatchPredicate}`)
      .run(
        rootKey,
        expected.modelId,
        expected.modelRevision,
        expected.dims,
        expected.preprocessingFingerprint,
        expected.chunkingVersion,
      );

    if (hasFileStates) {
      const updFile = database.prepare(
        `UPDATE codebase_file_states
         SET semantic_state = 'incompatible', updated_at = ?
         WHERE root_key = ? AND rel_path = ?`,
      );
      for (const r of affectedRows) {
        updFile.run(now, rootKey, r.rel_path);
      }
    }

    return {
      markedChunks: Number(updateRes.changes ?? 0),
      affectedFiles: affectedRows.length,
    };
  });
}

function encodeCursor(relPath: string, chunkId: string): string {
  return `${relPath}\0${chunkId}`;
}

function decodeCursor(cursor: string): { relPath: string; chunkId: string } | null {
  const sep = cursor.indexOf("\0");
  if (sep < 0) return null;
  return { relPath: cursor.slice(0, sep), chunkId: cursor.slice(sep + 1) };
}

export function selectCompatibleSemanticCandidates(options: {
  driver: SqliteDriver;
  rootKeys: readonly string[];
  expectedDims: number;
  expectedProfile?: EmbeddingCompatibilityProfile;
  scopePrefix?: string;
  ftsCandidateIds?: readonly string[];
  smallExactThreshold?: number;
  perQueryBudget?: number;
  continuationCursor?: string | null;
}): {
  candidateIds: string[];
  coverage: SemanticQueryCoverage;
} {
  const { driver, rootKeys } = options;
  if (rootKeys.length === 0) {
    return {
      candidateIds: [],
      coverage: {
        mode: "empty",
        approximate: false,
        semanticPartial: false,
        examinedCandidates: 0,
        eligibleCandidateEstimate: 0,
        examinedRatio: 1,
        continuationCursor: null,
        retrievalBudgetExhausted: false,
        incompatibleSkippedCount: 0,
      },
    };
  }

  const db = driver.database;
  const hasCompat = hasSemanticCompatColumns(driver);
  const ph = rootKeys.map(() => "?").join(", ");
  const clauses: string[] = [`root_key IN (${ph})`, "vector_json IS NOT NULL"];
  const params: Array<string | number> = [...rootKeys];

  if (options.scopePrefix) {
    const clean = options.scopePrefix.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    if (clean) {
      clauses.push("(rel_path LIKE ? OR rel_path = ?)");
      params.push(`${clean}/%`, clean);
    }
  }

  const compatClauses = [...clauses];
  const compatParams = [...params];
  if (hasCompat) {
    compatClauses.push("embedding_status = 'embedded'");
    compatClauses.push("embedding_dims = ?");
    compatParams.push(options.expectedDims);
    if (options.expectedProfile) {
      compatClauses.push("embedding_model_id = ?");
      compatClauses.push("embedding_model_revision = ?");
      compatClauses.push("preprocessing_fingerprint = ?");
      compatClauses.push("chunking_version = ?");
      compatParams.push(
        options.expectedProfile.modelId,
        options.expectedProfile.modelRevision,
        options.expectedProfile.preprocessingFingerprint,
        options.expectedProfile.chunkingVersion,
      );
    }
  }

  const totalVectorRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM codebase_chunks WHERE ${clauses.join(" AND ")}`)
    .get(...params) as { cnt: number };
  const compatCountRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM codebase_chunks WHERE ${compatClauses.join(" AND ")}`)
    .get(...compatParams) as { cnt: number };

  const totalVectors = Number(totalVectorRow.cnt);
  const totalEligible = Number(compatCountRow.cnt);
  const incompatibleSkippedCount = Math.max(0, totalVectors - totalEligible);

  if (totalEligible === 0) {
    return {
      candidateIds: [],
      coverage: {
        mode: "empty",
        approximate: false,
        semanticPartial: false,
        examinedCandidates: 0,
        eligibleCandidateEstimate: 0,
        examinedRatio: incompatibleSkippedCount > 0 ? 0 : 1,
        continuationCursor: null,
        retrievalBudgetExhausted: false,
        incompatibleSkippedCount,
      },
    };
  }

  const smallExactThreshold = Math.max(100, options.smallExactThreshold ?? 5_000);
  const perQueryBudget = Math.max(200, options.perQueryBudget ?? 2_400);
  const whereCompat = compatClauses.join(" AND ");

  // Mode 1: Small Exact — 100% keyset traversal over compatible chunks (no LIMIT 1500!)
  if (totalEligible <= smallExactThreshold) {
    const selected: string[] = [];
    let lastRel = "";
    let lastChunkId = "";
    const stmt = db.prepare(
      `SELECT rel_path, chunk_id
       FROM codebase_chunks
       WHERE ${whereCompat}
         AND (rel_path > ? OR (rel_path = ? AND chunk_id > ?))
       ORDER BY rel_path ASC, chunk_id ASC
       LIMIT 1000`,
    );

    for (;;) {
      const page = stmt.all(...compatParams, lastRel, lastRel, lastChunkId) as Array<{
        rel_path: string;
        chunk_id: string;
      }>;
      if (page.length === 0) break;
      for (const r of page) {
        selected.push(r.chunk_id);
        lastRel = r.rel_path;
        lastChunkId = r.chunk_id;
      }
      if (page.length < 1000) break;
    }

    return {
      candidateIds: selected,
      coverage: {
        mode: "exact_small",
        approximate: false,
        semanticPartial: false,
        examinedCandidates: selected.length,
        eligibleCandidateEstimate: totalEligible,
        examinedRatio: 1,
        continuationCursor: null,
        retrievalBudgetExhausted: false,
        incompatibleSkippedCount,
      },
    };
  }

  // Mode 2: Fair-Partitioned Bounded Partial — FTS5 narrowing + stratified directory slices or cursor resume
  const selectedSet = new Set<string>();
  const ftsBudget = Math.floor(perQueryBudget * 0.4);
  if (options.ftsCandidateIds && options.ftsCandidateIds.length > 0 && !options.continuationCursor) {
    const ftsSlice = options.ftsCandidateIds.slice(0, ftsBudget);
    const ftsPh = ftsSlice.map(() => "?").join(", ");
    const compatFts = db
      .prepare(`SELECT chunk_id FROM codebase_chunks WHERE ${whereCompat} AND chunk_id IN (${ftsPh})`)
      .all(...compatParams, ...ftsSlice) as Array<{ chunk_id: string }>;
    for (const r of compatFts) selectedSet.add(r.chunk_id);
  }

  let nextCursor: string | null = null;
  const remainingBudget = Math.max(1, perQueryBudget - selectedSet.size);

  const parsedCursor = options.continuationCursor ? decodeCursor(options.continuationCursor) : null;
  if (parsedCursor) {
    const pageRows = db
      .prepare(
        `SELECT rel_path, chunk_id
         FROM codebase_chunks
         WHERE ${whereCompat}
           AND (rel_path > ? OR (rel_path = ? AND chunk_id > ?))
         ORDER BY rel_path ASC, chunk_id ASC
         LIMIT ?`,
      )
      .all(...compatParams, parsedCursor.relPath, parsedCursor.relPath, parsedCursor.chunkId, remainingBudget) as Array<{
      rel_path: string;
      chunk_id: string;
    }>;
    for (const r of pageRows) selectedSet.add(r.chunk_id);
    if (pageRows.length >= remainingBudget) {
      const last = pageRows[pageRows.length - 1];
      if (last) nextCursor = encodeCursor(last.rel_path, last.chunk_id);
    }
  } else {
    // Stratified sampling across 8 uniform rel_path partitions eliminates recency bias
    const PARTITIONS = 8;
    const sliceSize = Math.max(1, Math.ceil(remainingBudget / PARTITIONS));
    const partStmt = db.prepare(
      `SELECT rel_path, chunk_id
       FROM codebase_chunks
       WHERE ${whereCompat}
       ORDER BY rel_path ASC, chunk_id ASC
       LIMIT ? OFFSET ?`,
    );
    for (let p = 0; p < PARTITIONS && selectedSet.size < perQueryBudget; p += 1) {
      const offset = Math.floor((p * totalEligible) / PARTITIONS);
      const rows = partStmt.all(...compatParams, sliceSize, offset) as Array<{ rel_path: string; chunk_id: string }>;
      for (const r of rows) {
        if (selectedSet.size >= perQueryBudget) break;
        selectedSet.add(r.chunk_id);
      }
      if (p === PARTITIONS - 1 && rows.length > 0) {
        const last = rows[rows.length - 1];
        if (last) nextCursor = encodeCursor(last.rel_path, last.chunk_id);
      }
    }
    // Set initial continuation cursor to end of first partition slice if full sweep did not exhaust
    if (!nextCursor && selectedSet.size > 0) {
      const anchor = db
        .prepare(
          `SELECT rel_path, chunk_id FROM codebase_chunks WHERE ${whereCompat} ORDER BY rel_path ASC, chunk_id ASC LIMIT 1 OFFSET ?`,
        )
        .get(...compatParams, Math.min(totalEligible - 1, sliceSize - 1)) as
        | { rel_path: string; chunk_id: string }
        | undefined;
      if (anchor) nextCursor = encodeCursor(anchor.rel_path, anchor.chunk_id);
    }
  }

  const examined = selectedSet.size;
  return {
    candidateIds: [...selectedSet],
    coverage: {
      mode: "bounded_partial",
      approximate: true,
      semanticPartial: examined < totalEligible,
      examinedCandidates: examined,
      eligibleCandidateEstimate: totalEligible,
      examinedRatio: Number((examined / Math.max(1, totalEligible)).toFixed(4)),
      continuationCursor: examined < totalEligible ? nextCursor : null,
      retrievalBudgetExhausted: examined >= perQueryBudget && examined < totalEligible,
      incompatibleSkippedCount,
    },
  };
}

/**
 * Pure SQLite aggregation RepoMap builder (no full-repo `listFiles()` JSON parsing or quadratic JS loops).
 */
export function buildRankedRepoMapSql(driver: SqliteDriver, rootKey: string, maxFiles = 40): RankedRepoMapResult | null {
  const db = driver.database;
  const limit = Math.max(1, Math.min(200, maxFiles));

  const countRow = db
    .prepare("SELECT COUNT(*) AS cnt FROM codebase_files WHERE root_key = ?")
    .get(rootKey) as { cnt: number };
  const totalIndexedFiles = Number(countRow.cnt);
  if (totalIndexedFiles === 0) return null;

  const hasSymRow = db
    .prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'codebase_symbols'")
    .get() as { ok?: number } | undefined;
  const hasSyms = Boolean(hasSymRow?.ok);

  const candidateCap = Math.max(limit * 6, 300);

  // 1. Indexed outgoing edge counts + symbol counts (all grouped inside SQLite)
  const baseCandidates = db
    .prepare(
      `WITH out_edges AS (
         SELECT from_file AS rel_path, COUNT(*) AS out_cnt
         FROM codebase_edges
         WHERE root_key = ?
         GROUP BY from_file
       ),
       sym_counts AS (
         ${hasSyms
           ? `SELECT rel_path, COUNT(*) AS sym_cnt FROM codebase_symbols WHERE root_key = ? GROUP BY rel_path`
           : `SELECT rel_path, json_array_length(symbols_json) AS sym_cnt FROM codebase_files WHERE root_key = ?`}
       )
       SELECT
         f.rel_path,
         COALESCE(sc.sym_cnt, 0) AS sym_cnt,
         COALESCE(oe.out_cnt, 0) AS out_cnt
       FROM codebase_files f
       LEFT JOIN sym_counts sc ON sc.rel_path = f.rel_path
       LEFT JOIN out_edges oe ON oe.rel_path = f.rel_path
       WHERE f.root_key = ?
       ORDER BY (COALESCE(oe.out_cnt, 0) * 0.25 + COALESCE(sc.sym_cnt, 0) * 0.15) DESC, f.rel_path ASC
       LIMIT ?`,
    )
    .all(rootKey, rootKey, rootKey, candidateCap) as Array<{
    rel_path: string;
    sym_cnt: number;
    out_cnt: number;
  }>;

  const scoreMap = new Map<string, { incoming: number; outCnt: number; symCnt: number }>();
  for (const row of baseCandidates) {
    scoreMap.set(row.rel_path, { incoming: 0, outCnt: row.out_cnt, symCnt: row.sym_cnt });
  }

  // 2. Indexed incoming target aggregation using codebase_edges_to_idx
  const inTargets = db
    .prepare(
      `SELECT to_target, COUNT(*) AS cnt
       FROM codebase_edges
       WHERE root_key = ? AND edge_kind IN ('import', 'call', 'export')
       GROUP BY to_target
       ORDER BY cnt DESC
       LIMIT 300`,
    )
    .all(rootKey) as Array<{ to_target: string; cnt: number }>;

  if (inTargets.length > 0) {
    const symHitStmt = hasSyms
      ? db.prepare("SELECT DISTINCT rel_path FROM codebase_symbols WHERE root_key = ? AND name = ? COLLATE NOCASE LIMIT 5")
      : null;

    const stemToFiles = new Map<string, string[]>();
    for (const rel of scoreMap.keys()) {
      const noExt = rel.replace(/\.[^./]+$/, "");
      const base = noExt.split("/").pop() ?? noExt;
      for (const k of [noExt, base]) {
        if (!k) continue;
        let list = stemToFiles.get(k);
        if (!list) {
          list = [];
          stemToFiles.set(k, list);
        }
        list.push(rel);
      }
    }

    for (const target of inTargets) {
      const cleanTarget = target.to_target.replace(/\\/g, "/").replace(/^(?:\.\.?\/)+/, "").replace(/\.[^./]+$/, "");
      const matched = stemToFiles.get(cleanTarget) ?? stemToFiles.get(cleanTarget.split("/").pop() ?? "") ?? [];
      for (const m of matched) {
        const entry = scoreMap.get(m);
        if (entry) entry.incoming += Number(target.cnt);
      }
      if (symHitStmt) {
        const symRows = symHitStmt.all(rootKey, target.to_target) as Array<{ rel_path: string }>;
        for (const sr of symRows) {
          let entry = scoreMap.get(sr.rel_path);
          if (!entry) {
            entry = { incoming: 0, outCnt: 0, symCnt: 1 };
            scoreMap.set(sr.rel_path, entry);
          }
          entry.incoming += Number(target.cnt);
        }
      }
    }
  }

  const rankedRows = [...scoreMap.entries()]
    .map(([relPath, stats]) => ({
      relPath,
      rank: Number((1.0 + stats.incoming + stats.outCnt * 0.25 + stats.symCnt * 0.15).toFixed(2)),
    }))
    .sort((a, b) => b.rank - a.rank || a.relPath.localeCompare(b.relPath))
    .slice(0, limit);

  const topPaths = rankedRows.map((r) => r.relPath);
  const symMap = new Map<string, Array<{ name: string; kind: string; line: number; signature: string }>>();

  if (topPaths.length > 0) {
    const ph = topPaths.map(() => "?").join(", ");
    if (hasSyms) {
      const symRows = db
        .prepare(
          `SELECT rel_path, name, kind, start_line, signature
           FROM codebase_symbols
           WHERE root_key = ? AND rel_path IN (${ph})
           ORDER BY rel_path ASC, start_line ASC`,
        )
        .all(rootKey, ...topPaths) as Array<{
        rel_path: string;
        name: string;
        kind: string;
        start_line: number;
        signature: string;
      }>;
      for (const s of symRows) {
        let list = symMap.get(s.rel_path);
        if (!list) {
          list = [];
          symMap.set(s.rel_path, list);
        }
        if (list.length < 20) {
          list.push({ name: s.name, kind: s.kind, line: s.start_line, signature: s.signature });
        }
      }
    } else {
      const fRows = db
        .prepare(`SELECT rel_path, symbols_json FROM codebase_files WHERE root_key = ? AND rel_path IN (${ph})`)
        .all(rootKey, ...topPaths) as Array<{ rel_path: string; symbols_json: string }>;
      for (const f of fRows) {
        const parsed = JSON.parse(f.symbols_json || "[]") as Array<{ name: string; kind: string; line: number; signature?: string }>;
        symMap.set(
          f.rel_path,
          parsed.slice(0, 20).map((s) => ({
            name: s.name,
            kind: s.kind,
            line: s.line,
            signature: s.signature ?? `${s.kind} ${s.name}`,
          })),
        );
      }
    }
  }

  const files: RankedRepoMapFileSummary[] = rankedRows.map((row) => {
    const syms = symMap.get(row.relPath) ?? [];
    return {
      file: row.relPath,
      rank: row.rank,
      symbols: syms.map((s) => ({
        file: row.relPath,
        name: s.name,
        kind: s.kind,
        line: s.line,
        signature: s.signature || `${s.kind} ${s.name}`,
        rank: row.rank,
      })),
    };
  });

  const summaryText = files
    .map((entry) => {
      const syms = entry.symbols.slice(0, 8).map((s) => `${s.name}:${s.line}`).join(", ");
      return `${entry.file} (rank=${entry.rank})${syms ? ` — ${syms}` : ""}`;
    })
    .join("\n");

  return { files, summaryText, totalIndexedFiles };
}

/**
 * Multi-hop bounded architecture graph export (imports, calls, api_route, db_table, exports) for any-scale inspection.
 */
export function exportArchitectureGraphSliceSql(
  driver: SqliteDriver,
  rootKey: string,
  options: { seedFiles?: readonly string[]; maxHops?: number; maxNodes?: number; maxEdges?: number } = {},
): ArchitectureGraphSlice {
  const maxHops = Math.max(1, Math.min(3, options.maxHops ?? 2));
  const maxNodes = Math.max(5, Math.min(120, options.maxNodes ?? 48));
  const maxEdges = Math.max(10, Math.min(400, options.maxEdges ?? 160));
  const db = driver.database;

  let frontier = options.seedFiles && options.seedFiles.length > 0 ? [...options.seedFiles] : [];
  if (frontier.length === 0) {
    const top = buildRankedRepoMapSql(driver, rootKey, Math.min(12, maxNodes));
    frontier = top ? top.files.map((f) => f.file) : [];
  }

  const nodeMap = new Map<string, ArchitectureGraphNode>();
  const ensureNode = (id: string, kind: ArchitectureGraphNode["kind"]): ArchitectureGraphNode => {
    let n = nodeMap.get(id);
    if (!n) {
      n = { id, kind, label: id, inDegree: 0, outDegree: 0, topSymbols: [] };
      nodeMap.set(id, n);
    }
    return n;
  };

  for (const seed of frontier) {
    if (nodeMap.size < maxNodes) ensureNode(seed, "file");
  }

  const collectedEdges: ArchitectureGraphEdge[] = [];
  const edgeDedup = new Set<string>();
  const visitedFiles = new Set<string>(frontier);
  let truncated = false;

  for (let hop = 0; hop < maxHops && frontier.length > 0; hop += 1) {
    const ph = frontier.map(() => "?").join(", ");
    const outRows = db
      .prepare(
        `SELECT from_file, from_symbol, edge_kind, to_target, line
         FROM codebase_edges
         WHERE root_key = ? AND from_file IN (${ph})
         LIMIT ?`,
      )
      .all(rootKey, ...frontier, maxEdges) as Array<{
      from_file: string;
      from_symbol: string;
      edge_kind: CodebaseEdgeKind;
      to_target: string;
      line: number;
    }>;

    const nextFrontier: string[] = [];
    for (const r of outRows) {
      if (collectedEdges.length >= maxEdges) {
        truncated = true;
        break;
      }
      const key = `${r.from_file}->${r.edge_kind}->${r.to_target}@${r.line}`;
      if (edgeDedup.has(key)) continue;
      edgeDedup.add(key);

      const targetKind: ArchitectureGraphNode["kind"] =
        r.edge_kind === "api_route"
          ? "api_route"
          : r.edge_kind === "db_table"
            ? "db_table"
            : "external_module";
      if (!nodeMap.has(r.to_target) && nodeMap.size >= maxNodes) {
        truncated = true;
        continue;
      }
      const fromNode = ensureNode(r.from_file, "file");
      const toNode = ensureNode(r.to_target, targetKind);
      fromNode.outDegree += 1;
      toNode.inDegree += 1;
      collectedEdges.push({
        from: r.from_file,
        to: r.to_target,
        edgeKind: r.edge_kind,
        line: r.line,
        fromSymbol: r.from_symbol,
      });

      if (r.edge_kind === "import" && r.to_target.startsWith(".")) {
        const stem = r.to_target.replace(/^\.\//, "");
        const candidate = db
          .prepare("SELECT rel_path FROM codebase_files WHERE root_key = ? AND rel_path LIKE ? LIMIT 1")
          .get(rootKey, `%${stem}%`) as { rel_path: string } | undefined;
        if (candidate && !visitedFiles.has(candidate.rel_path) && nodeMap.size < maxNodes) {
          visitedFiles.add(candidate.rel_path);
          nextFrontier.push(candidate.rel_path);
        }
      }
    }
    frontier = nextFrontier;
  }

  // Hydrate top symbols for file nodes
  const fileIds = [...nodeMap.values()].filter((n) => n.kind === "file").map((n) => n.id);
  if (fileIds.length > 0) {
    const fPh = fileIds.map(() => "?").join(", ");
    const symRows = db
      .prepare(
        `SELECT rel_path, name FROM codebase_symbols WHERE root_key = ? AND rel_path IN (${fPh}) ORDER BY start_line ASC`,
      )
      .all(rootKey, ...fileIds) as Array<{ rel_path: string; name: string }>;
    for (const sr of symRows) {
      const node = nodeMap.get(sr.rel_path);
      if (node && node.topSymbols.length < 8) node.topSymbols.push(sr.name);
    }
  }

  return {
    rootKey,
    nodes: [...nodeMap.values()],
    edges: collectedEdges,
    truncated,
  };
}

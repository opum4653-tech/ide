/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SqliteDriver } from "./driver";
import {
  buildRankedRepoMapSql,
  exportArchitectureGraphSliceSql,
  hasSemanticCompatColumns,
  invalidateIncompatibleChunks,
  selectCompatibleSemanticCandidates,
  type ArchitectureGraphEdge,
  type ArchitectureGraphNode,
  type ArchitectureGraphSlice,
  type ChunkEmbeddingStatus,
  type EmbeddingCompatibilityProfile,
  type RankedRepoMapFileSummary,
  type RankedRepoMapResult,
  type RankedRepoMapSymbolSummary,
  type SemanticQueryCoverage,
} from "./semanticRetrieval";

export type {
  ArchitectureGraphEdge,
  ArchitectureGraphNode,
  ArchitectureGraphSlice,
  ChunkEmbeddingStatus,
  EmbeddingCompatibilityProfile,
  RankedRepoMapFileSummary,
  RankedRepoMapResult,
  RankedRepoMapSymbolSummary,
  SemanticQueryCoverage,
};

export type CodebaseEdgeKind = "call" | "import" | "api_route" | "db_table" | "export";

export interface CodebaseSymbolInput {
  symbolId?: string;
  name: string;
  kind: string;
  line: number;
  endLine?: number;
  containerName?: string;
  signature?: string;
}

export interface CodebaseSymbolHit {
  symbolId: string;
  rootKey: string;
  relPath: string;
  name: string;
  kind: string;
  containerName: string;
  startLine: number;
  endLine: number;
  signature: string;
  score: number;
}

export interface CodebaseFileRecord {
  rootKey: string;
  relPath: string;
  mtimeMs: number;
  sizeBytes: number;
  sha256: string;
  language: string;
  symbols: Array<{ name: string; kind: string; line: number; endLine?: number; containerName?: string; signature?: string }>;
  updatedAt: string;
}

export interface CodebaseFileStat {
  relPath: string;
  mtimeMs: number;
  sizeBytes: number;
  sha256: string;
}

export interface CodebaseChunkInput {
  chunkId: string;
  startLine: number;
  endLine: number;
  symbolName?: string;
  chunkKind?: string;
  content: string;
  tokensApprox?: number;
  vector?: readonly number[];
  contentSha256?: string;
  embeddingModelId?: string;
  embeddingModelRevision?: string;
  embeddingDims?: number;
  preprocessingFingerprint?: string;
  chunkingVersion?: number;
  embeddingStatus?: ChunkEmbeddingStatus;
}

export interface CodebaseEdgeInput {
  edgeId: string;
  fromFile: string;
  fromSymbol?: string;
  edgeKind: CodebaseEdgeKind;
  toTarget: string;
  line: number;
}

export interface CodebaseFileIndexBatchItem {
  rootKey: string;
  relPath: string;
  mtimeMs: number;
  sizeBytes: number;
  sha256: string;
  language: string;
  symbols: CodebaseFileRecord["symbols"];
  chunks: readonly CodebaseChunkInput[];
  edges: readonly CodebaseEdgeInput[];
}

export interface CodebaseChunkHit {
  chunkId: string;
  rootKey: string;
  relPath: string;
  startLine: number;
  endLine: number;
  symbolName: string;
  chunkKind: string;
  content: string;
  score: number;
}

export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i += 1) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

function sparseDotProduct(
  qIndices: readonly number[],
  qValues: readonly number[],
  candidate: readonly number[],
): number {
  const candLen = candidate.length;
  let sum = 0;
  for (let i = 0; i < qIndices.length; i += 1) {
    const idx = qIndices[i]!;
    if (idx < candLen) {
      sum += qValues[i]! * candidate[idx]!;
    }
  }
  return sum;
}

function buildFtsMatchQuery(raw: string): string {
  const tokens = raw
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^a-zA-Z0-9_]+/u)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return "";
  return [...new Set(tokens)].slice(0, 12).map((t) => `"${t.replace(/"/g, "\"\"")}"`).join(" OR ");
}

const PARSED_CHUNK_VECTOR_CACHE_MAX = 8192;

export class CodebaseIndexStore {
  private readonly parsedVectorCache = new Map<string, number[]>();
  private symbolsTablePresent: boolean | null = null;

  constructor(
    public readonly driver: SqliteDriver,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  __clearParsedVectorCacheForTest(): void {
    this.parsedVectorCache.clear();
  }

  private hasSymbolsTables(): boolean {
    if (this.symbolsTablePresent !== null) return this.symbolsTablePresent;
    const row = this.driver.database
      .prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'codebase_symbols'")
      .get() as { ok?: number } | undefined;
    this.symbolsTablePresent = Boolean(row?.ok);
    return this.symbolsTablePresent;
  }

  private cacheParsedVector(chunkId: string, vec: number[]): void {
    if (this.parsedVectorCache.has(chunkId)) {
      this.parsedVectorCache.delete(chunkId);
    }
    this.parsedVectorCache.set(chunkId, vec);
    while (this.parsedVectorCache.size > PARSED_CHUNK_VECTOR_CACHE_MAX) {
      const oldest = this.parsedVectorCache.keys().next().value;
      if (oldest === undefined) break;
      this.parsedVectorCache.delete(oldest);
    }
  }

  getFileCount(rootKey: string): number {
    const row = this.driver.database
      .prepare("SELECT COUNT(*) AS cnt FROM codebase_files WHERE root_key = ?")
      .get(rootKey) as { cnt: number };
    return Number(row.cnt);
  }

  hasIndexedFiles(rootKey: string): boolean {
    const row = this.driver.database
      .prepare("SELECT 1 AS ok FROM codebase_files WHERE root_key = ? LIMIT 1")
      .get(rootKey) as { ok?: number } | undefined;
    return Boolean(row?.ok);
  }

  listFiles(rootKey: string): CodebaseFileRecord[] {
    const rows = this.driver.database
      .prepare("SELECT * FROM codebase_files WHERE root_key = ?")
      .all(rootKey) as Array<{
      root_key: string;
      rel_path: string;
      mtime_ms: number;
      size_bytes: number;
      sha256: string;
      language: string;
      symbols_json: string;
      updated_at: string;
    }>;
    return rows.map((r) => ({
      rootKey: r.root_key,
      relPath: r.rel_path,
      mtimeMs: r.mtime_ms,
      sizeBytes: r.size_bytes,
      sha256: r.sha256,
      language: r.language,
      symbols: JSON.parse(r.symbols_json || "[]") as CodebaseFileRecord["symbols"],
      updatedAt: r.updated_at,
    }));
  }

  listFileStats(rootKey: string): Map<string, CodebaseFileStat> {
    const rows = this.driver.database
      .prepare("SELECT rel_path, mtime_ms, size_bytes, sha256 FROM codebase_files WHERE root_key = ?")
      .all(rootKey) as Array<{
      rel_path: string;
      mtime_ms: number;
      size_bytes: number;
      sha256: string;
    }>;
    const out = new Map<string, CodebaseFileStat>();
    for (const r of rows) {
      out.set(r.rel_path, {
        relPath: r.rel_path,
        mtimeMs: r.mtime_ms,
        sizeBytes: r.size_bytes,
        sha256: r.sha256,
      });
    }
    return out;
  }

  getFileRecord(rootKey: string, relPath: string): CodebaseFileRecord | undefined {
    const row = this.driver.database
      .prepare("SELECT * FROM codebase_files WHERE root_key = ? AND rel_path = ?")
      .get(rootKey, relPath) as
      | {
          root_key: string;
          rel_path: string;
          mtime_ms: number;
          size_bytes: number;
          sha256: string;
          language: string;
          symbols_json: string;
          updated_at: string;
        }
      | undefined;
    if (!row) return undefined;
    return {
      rootKey: row.root_key,
      relPath: row.rel_path,
      mtimeMs: row.mtime_ms,
      sizeBytes: row.size_bytes,
      sha256: row.sha256,
      language: row.language,
      symbols: JSON.parse(row.symbols_json || "[]") as CodebaseFileRecord["symbols"],
      updatedAt: row.updated_at,
    };
  }

  private upsertFileInTx(
    database: SqliteDriver["database"],
    input: CodebaseFileIndexBatchItem,
    updatedAt: string,
    hasSyms: boolean,
  ): void {
    database
      .prepare(
        `INSERT INTO codebase_files(root_key, rel_path, mtime_ms, size_bytes, sha256, language, symbols_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(root_key, rel_path) DO UPDATE SET
           mtime_ms = excluded.mtime_ms,
           size_bytes = excluded.size_bytes,
           sha256 = excluded.sha256,
           language = excluded.language,
           symbols_json = excluded.symbols_json,
           updated_at = excluded.updated_at`,
      )
      .run(
        input.rootKey,
        input.relPath,
        input.mtimeMs,
        input.sizeBytes,
        input.sha256,
        input.language,
        JSON.stringify(input.symbols),
        updatedAt,
      );

    const existingChunkRows = database
      .prepare("SELECT chunk_id FROM codebase_chunks WHERE root_key = ? AND rel_path = ?")
      .all(input.rootKey, input.relPath) as Array<{ chunk_id: string }>;
    if (existingChunkRows.length > 0) {
      const delFtsChunk = database.prepare("DELETE FROM codebase_chunks_fts WHERE chunk_id = ?");
      for (const row of existingChunkRows) {
        delFtsChunk.run(row.chunk_id);
        this.parsedVectorCache.delete(row.chunk_id);
      }
    }
    database.prepare("DELETE FROM codebase_chunks WHERE root_key = ? AND rel_path = ?").run(input.rootKey, input.relPath);
    database.prepare("DELETE FROM codebase_edges WHERE root_key = ? AND from_file = ?").run(input.rootKey, input.relPath);

    if (input.chunks.length > 0) {
      const hasCompat = hasSemanticCompatColumns(this.driver);
      const insChunk = hasCompat
        ? database.prepare(
            `INSERT INTO codebase_chunks(
               chunk_id, root_key, rel_path, start_line, end_line, symbol_name, chunk_kind,
               content, tokens_approx, vector_json, updated_at,
               content_sha256, embedding_model_id, embedding_model_revision, embedding_dims,
               preprocessing_fingerprint, chunking_version, embedding_status
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
        : database.prepare(
            `INSERT INTO codebase_chunks(chunk_id, root_key, rel_path, start_line, end_line, symbol_name, chunk_kind, content, tokens_approx, vector_json, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          );
      const insFts = database.prepare(
        `INSERT INTO codebase_chunks_fts(chunk_id, root_key, rel_path, symbol_name, content)
         VALUES (?, ?, ?, ?, ?)`,
      );
      for (const chunk of input.chunks) {
        if (hasCompat) {
          const dims = chunk.embeddingDims ?? (chunk.vector ? chunk.vector.length : null);
          insChunk.run(
            chunk.chunkId,
            input.rootKey,
            input.relPath,
            chunk.startLine,
            chunk.endLine,
            chunk.symbolName ?? "",
            chunk.chunkKind ?? "block",
            chunk.content,
            chunk.tokensApprox ?? Math.ceil(chunk.content.length / 4),
            chunk.vector ? JSON.stringify(chunk.vector) : null,
            updatedAt,
            chunk.contentSha256 ?? input.sha256,
            chunk.embeddingModelId ?? null,
            chunk.embeddingModelRevision ?? null,
            dims,
            chunk.preprocessingFingerprint ?? null,
            chunk.chunkingVersion ?? 1,
            chunk.embeddingStatus ?? (chunk.vector ? "embedded" : "pending"),
          );
        } else {
          insChunk.run(
            chunk.chunkId,
            input.rootKey,
            input.relPath,
            chunk.startLine,
            chunk.endLine,
            chunk.symbolName ?? "",
            chunk.chunkKind ?? "block",
            chunk.content,
            chunk.tokensApprox ?? Math.ceil(chunk.content.length / 4),
            chunk.vector ? JSON.stringify(chunk.vector) : null,
            updatedAt,
          );
        }
        insFts.run(chunk.chunkId, input.rootKey, input.relPath, chunk.symbolName ?? "", chunk.content);
        if (chunk.vector) {
          this.cacheParsedVector(chunk.chunkId, [...chunk.vector]);
        }
      }
    }

    if (input.edges.length > 0) {
      const insEdge = database.prepare(
        `INSERT INTO codebase_edges(edge_id, root_key, from_file, from_symbol, edge_kind, to_target, line, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const edge of input.edges) {
        insEdge.run(
          edge.edgeId,
          input.rootKey,
          edge.fromFile,
          edge.fromSymbol ?? "",
          edge.edgeKind,
          edge.toTarget,
          edge.line,
          updatedAt,
        );
      }
    }

    if (hasSyms) {
      const existingSymRows = database
        .prepare("SELECT symbol_id FROM codebase_symbols WHERE root_key = ? AND rel_path = ?")
        .all(input.rootKey, input.relPath) as Array<{ symbol_id: string }>;
      if (existingSymRows.length > 0) {
        const delSymFts = database.prepare("DELETE FROM codebase_symbols_fts WHERE symbol_id = ?");
        for (const row of existingSymRows) {
          delSymFts.run(row.symbol_id);
        }
      }
      database.prepare("DELETE FROM codebase_symbols WHERE root_key = ? AND rel_path = ?").run(input.rootKey, input.relPath);

      if (input.symbols.length > 0) {
        const insSym = database.prepare(
          `INSERT OR REPLACE INTO codebase_symbols(symbol_id, root_key, rel_path, name, kind, container_name, start_line, end_line, signature, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        );
        const insSymFts = database.prepare(
          `INSERT INTO codebase_symbols_fts(symbol_id, root_key, rel_path, name, kind, signature)
           VALUES (?, ?, ?, ?, ?, ?)`,
        );
        for (let i = 0; i < input.symbols.length; i += 1) {
          const sym = input.symbols[i]!;
          const symbolId = `${input.rootKey}:${input.relPath}:${sym.line}:${sym.name}:${i}`;
          const sig = sym.signature ?? `${sym.kind} ${sym.name}`;
          insSym.run(
            symbolId,
            input.rootKey,
            input.relPath,
            sym.name,
            sym.kind,
            sym.containerName ?? "",
            sym.line,
            sym.endLine ?? sym.line,
            sig,
            updatedAt,
          );
          insSymFts.run(symbolId, input.rootKey, input.relPath, sym.name, sym.kind, sig);
        }
      }
    }
  }

  replaceFileIndex(input: CodebaseFileIndexBatchItem): Promise<void> {
    const hasSyms = this.hasSymbolsTables();
    return this.driver.runExclusive((database) => {
      this.upsertFileInTx(database, input, this.now(), hasSyms);
    });
  }

  replaceFileIndexBatch(items: readonly CodebaseFileIndexBatchItem[]): Promise<void> {
    if (items.length === 0) return Promise.resolve();
    const hasSyms = this.hasSymbolsTables();
    return this.driver.runExclusive((database) => {
      const updatedAt = this.now();
      for (const item of items) {
        this.upsertFileInTx(database, item, updatedAt, hasSyms);
      }
    });
  }

  private deleteFileInTx(database: SqliteDriver["database"], rootKey: string, relPath: string, hasSyms: boolean): void {
    const existing = database
      .prepare("SELECT chunk_id FROM codebase_chunks WHERE root_key = ? AND rel_path = ?")
      .all(rootKey, relPath) as Array<{ chunk_id: string }>;
    if (existing.length > 0) {
      const delChunkFts = database.prepare("DELETE FROM codebase_chunks_fts WHERE chunk_id = ?");
      for (const row of existing) {
        delChunkFts.run(row.chunk_id);
        this.parsedVectorCache.delete(row.chunk_id);
      }
    }
    database.prepare("DELETE FROM codebase_chunks WHERE root_key = ? AND rel_path = ?").run(rootKey, relPath);
    database.prepare("DELETE FROM codebase_edges WHERE root_key = ? AND from_file = ?").run(rootKey, relPath);
    database.prepare("DELETE FROM codebase_files WHERE root_key = ? AND rel_path = ?").run(rootKey, relPath);
    if (hasSyms) {
      const existingSyms = database
        .prepare("SELECT symbol_id FROM codebase_symbols WHERE root_key = ? AND rel_path = ?")
        .all(rootKey, relPath) as Array<{ symbol_id: string }>;
      if (existingSyms.length > 0) {
        const delSymFts = database.prepare("DELETE FROM codebase_symbols_fts WHERE symbol_id = ?");
        for (const row of existingSyms) {
          delSymFts.run(row.symbol_id);
        }
      }
      database.prepare("DELETE FROM codebase_symbols WHERE root_key = ? AND rel_path = ?").run(rootKey, relPath);
    }
  }

  deleteFile(rootKey: string, relPath: string): Promise<void> {
    const hasSyms = this.hasSymbolsTables();
    return this.driver.runExclusive((database) => {
      this.deleteFileInTx(database, rootKey, relPath, hasSyms);
    });
  }

  deleteFilesBatch(rootKey: string, relPaths: readonly string[]): Promise<void> {
    if (relPaths.length === 0) return Promise.resolve();
    const hasSyms = this.hasSymbolsTables();
    return this.driver.runExclusive((database) => {
      for (const relPath of relPaths) {
        this.deleteFileInTx(database, rootKey, relPath, hasSyms);
      }
    });
  }

  searchSymbols(options: {
    rootKeys: readonly string[];
    query: string;
    kinds?: readonly string[];
    limit?: number;
  }): CodebaseSymbolHit[] {
    if (!this.hasSymbolsTables() || options.rootKeys.length === 0) return [];
    const query = options.query.trim();
    if (!query) return [];
    const limit = Math.max(1, Math.min(100, options.limit ?? 25));
    const placeholders = options.rootKeys.map(() => "?").join(", ");
    const seen = new Map<string, CodebaseSymbolHit>();

    // 1. Exact & prefix indexed lookup via codebase_symbols_root_name_idx
    const exactRows = this.driver.database
      .prepare(
        `SELECT symbol_id, root_key, rel_path, name, kind, container_name, start_line, end_line, signature
         FROM codebase_symbols
         WHERE root_key IN (${placeholders}) AND name LIKE ? COLLATE NOCASE
         LIMIT ?`,
      )
      .all(...options.rootKeys, `${query}%`, limit * 2) as Array<{
      symbol_id: string;
      root_key: string;
      rel_path: string;
      name: string;
      kind: string;
      container_name: string;
      start_line: number;
      end_line: number;
      signature: string;
    }>;

    const lowerQ = query.toLowerCase();
    for (const r of exactRows) {
      if (options.kinds && options.kinds.length > 0 && !options.kinds.includes(r.kind)) continue;
      const lowerName = r.name.toLowerCase();
      const score = lowerName === lowerQ ? 10.0 : lowerName.startsWith(lowerQ) ? 6.0 : 3.0;
      seen.set(r.symbol_id, {
        symbolId: r.symbol_id,
        rootKey: r.root_key,
        relPath: r.rel_path,
        name: r.name,
        kind: r.kind,
        containerName: r.container_name,
        startLine: r.start_line,
        endLine: r.end_line,
        signature: r.signature,
        score,
      });
    }

    // 2. Full-text BM25 match across name/rel_path/signature
    const ftsQuery = buildFtsMatchQuery(query);
    if (ftsQuery) {
      try {
        const ftsRows = this.driver.database
          .prepare(
            `SELECT s.symbol_id, s.root_key, s.rel_path, s.name, s.kind, s.container_name, s.start_line, s.end_line, s.signature, bm25(codebase_symbols_fts) AS rank
             FROM codebase_symbols_fts f
             JOIN codebase_symbols s ON s.symbol_id = f.symbol_id
             WHERE codebase_symbols_fts MATCH ? AND s.root_key IN (${placeholders})
             ORDER BY rank ASC
             LIMIT ?`,
          )
          .all(ftsQuery, ...options.rootKeys, limit * 3) as Array<{
          symbol_id: string;
          root_key: string;
          rel_path: string;
          name: string;
          kind: string;
          container_name: string;
          start_line: number;
          end_line: number;
          signature: string;
        }>;
        ftsRows.forEach((r, idx) => {
          if (options.kinds && options.kinds.length > 0 && !options.kinds.includes(r.kind)) return;
          const prev = seen.get(r.symbol_id);
          const ftsBoost = 2.0 / (1 + idx * 0.25);
          if (!prev || ftsBoost > prev.score) {
            seen.set(r.symbol_id, {
              symbolId: r.symbol_id,
              rootKey: r.root_key,
              relPath: r.rel_path,
              name: r.name,
              kind: r.kind,
              containerName: r.container_name,
              startLine: r.start_line,
              endLine: r.end_line,
              signature: r.signature,
              score: Math.max(prev?.score ?? 0, ftsBoost),
            });
          }
        });
      } catch {
        // Ignore invalid FTS query fallback
      }
    }

    return [...seen.values()]
      .sort((a, b) => b.score - a.score || a.name.length - b.name.length || a.relPath.localeCompare(b.relPath))
      .slice(0, limit);
  }

  invalidateIncompatibleEmbeddings(
    rootKey: string,
    expectedProfile: EmbeddingCompatibilityProfile,
  ): Promise<{ markedChunks: number; affectedFiles: number }> {
    return invalidateIncompatibleChunks(this.driver, rootKey, expectedProfile);
  }

  buildRankedRepoMap(rootKey: string, maxFiles = 40): RankedRepoMapResult | null {
    return buildRankedRepoMapSql(this.driver, rootKey, maxFiles);
  }

  exportArchitectureGraphSlice(
    rootKey: string,
    options?: { seedFiles?: readonly string[]; maxHops?: number; maxNodes?: number; maxEdges?: number },
  ): ArchitectureGraphSlice {
    return exportArchitectureGraphSliceSql(this.driver, rootKey, options);
  }

  searchHybrid(options: {
    rootKeys: readonly string[];
    query: string;
    queryVector?: readonly number[];
    expectedProfile?: EmbeddingCompatibilityProfile;
    scopePrefix?: string;
    smallExactThreshold?: number;
    perQueryBudget?: number;
    continuationCursor?: string | null;
    limit?: number;
  }): CodebaseChunkHit[] {
    return this.searchHybridDetailed(options).hits;
  }

  searchHybridDetailed(options: {
    rootKeys: readonly string[];
    query: string;
    queryVector?: readonly number[];
    expectedProfile?: EmbeddingCompatibilityProfile;
    scopePrefix?: string;
    smallExactThreshold?: number;
    perQueryBudget?: number;
    continuationCursor?: string | null;
    limit?: number;
  }): {
    hits: CodebaseChunkHit[];
    lexicalHitsCount: number;
    vectorHitsCount: number;
    coverage: SemanticQueryCoverage;
  } {
    const emptyCoverage: SemanticQueryCoverage = {
      mode: "empty",
      approximate: false,
      semanticPartial: false,
      examinedCandidates: 0,
      eligibleCandidateEstimate: 0,
      examinedRatio: 1,
      continuationCursor: null,
      retrievalBudgetExhausted: false,
      incompatibleSkippedCount: 0,
    };
    if (options.rootKeys.length === 0) {
      return { hits: [], lexicalHitsCount: 0, vectorHitsCount: 0, coverage: emptyCoverage };
    }

    const limit = Math.max(1, Math.min(50, options.limit ?? 12));
    const placeholders = options.rootKeys.map(() => "?").join(", ");
    const rrfScores = new Map<string, { score: number; row?: CodebaseChunkHit }>();
    const cleanScope = options.scopePrefix?.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "") ?? "";

    // 1. Separated Lexical BM25 via FTS5 (independent from semantic vector cap/truncation)
    let lexicalHitsCount = 0;
    const ftsCandidateIds: string[] = [];
    const ftsQuery = buildFtsMatchQuery(options.query);
    if (ftsQuery) {
      try {
        const scopeSql = cleanScope ? " AND (c.rel_path LIKE ? OR c.rel_path = ?)" : "";
        const scopeArgs = cleanScope ? [`${cleanScope}/%`, cleanScope] : [];
        const ftsRows = this.driver.database
          .prepare(
            `SELECT c.chunk_id, c.root_key, c.rel_path, c.start_line, c.end_line, c.symbol_name, c.chunk_kind, c.content, bm25(codebase_chunks_fts) AS rank
             FROM codebase_chunks_fts f
             JOIN codebase_chunks c ON c.chunk_id = f.chunk_id
             WHERE codebase_chunks_fts MATCH ? AND c.root_key IN (${placeholders})${scopeSql}
             ORDER BY rank ASC
             LIMIT ?`,
          )
          .all(ftsQuery, ...options.rootKeys, ...scopeArgs, limit * 4) as Array<{
          chunk_id: string;
          root_key: string;
          rel_path: string;
          start_line: number;
          end_line: number;
          symbol_name: string;
          chunk_kind: string;
          content: string;
        }>;
        lexicalHitsCount = ftsRows.length;
        ftsRows.forEach((row, idx) => {
          ftsCandidateIds.push(row.chunk_id);
          const prev = rrfScores.get(row.chunk_id)?.score ?? 0;
          rrfScores.set(row.chunk_id, {
            score: prev + 1 / (60 + idx + 1),
            row: {
              chunkId: row.chunk_id,
              rootKey: row.root_key,
              relPath: row.rel_path,
              startLine: row.start_line,
              endLine: row.end_line,
              symbolName: row.symbol_name,
              chunkKind: row.chunk_kind,
              content: row.content,
              score: 0,
            },
          });
        });
      } catch {
        // Ignore FTS query syntax fallback
      }
    }

    // 2. Separated Semantic Vector Retrieval:
    //    - Small Exact mode when compatible chunks <= threshold (100% examined, approximate=false)
    //    - Fair-Partitioned Bounded Partial mode with FTS narrowing + stratified rel_path slices + cursor
    let coverage = emptyCoverage;
    let vectorHitsCount = 0;

    if (options.queryVector && options.queryVector.length > 0) {
      const qIndices: number[] = [];
      const qValues: number[] = [];
      for (let i = 0; i < options.queryVector.length; i += 1) {
        const v = options.queryVector[i] ?? 0;
        if (v !== 0) {
          qIndices.push(i);
          qValues.push(v);
        }
      }
      if (qIndices.length > 0) {
        const expectedDims = options.expectedProfile?.dims ?? options.queryVector.length;
        const selection = selectCompatibleSemanticCandidates({
          driver: this.driver,
          rootKeys: options.rootKeys,
          expectedDims,
          expectedProfile: options.expectedProfile,
          scopePrefix: cleanScope || undefined,
          ftsCandidateIds,
          smallExactThreshold: options.smallExactThreshold,
          perQueryBudget: options.perQueryBudget,
          continuationCursor: options.continuationCursor,
        });
        coverage = selection.coverage;

        const missingIds: string[] = [];
        for (const id of selection.candidateIds) {
          if (!this.parsedVectorCache.has(id)) {
            missingIds.push(id);
          }
        }

        for (let offset = 0; offset < missingIds.length; offset += 500) {
          const chunk = missingIds.slice(offset, offset + 500);
          const idPh = chunk.map(() => "?").join(", ");
          const vecRows = this.driver.database
            .prepare(`SELECT chunk_id, vector_json FROM codebase_chunks WHERE chunk_id IN (${idPh})`)
            .all(...chunk) as Array<{ chunk_id: string; vector_json: string | null }>;
          for (const vr of vecRows) {
            if (!vr.vector_json) continue;
            const parsed = JSON.parse(vr.vector_json) as number[];
            this.cacheParsedVector(vr.chunk_id, parsed);
          }
        }

        const vecWinners: Array<{ chunkId: string; sim: number }> = [];
        const vecLimit = limit * 3;
        for (const id of selection.candidateIds) {
          const vec = this.parsedVectorCache.get(id);
          if (!vec || vec.length !== expectedDims) continue;
          const sim = sparseDotProduct(qIndices, qValues, vec);
          if (sim > 0.08) {
            vecWinners.push({ chunkId: id, sim });
          }
        }
        vecWinners.sort((a, b) => b.sim - a.sim);
        const topWinners = vecWinners.slice(0, vecLimit);
        vectorHitsCount = topWinners.length;

        const missingWinnerRows = topWinners
          .map((w) => w.chunkId)
          .filter((id) => !rrfScores.get(id)?.row);

        const hydratedById = new Map<string, CodebaseChunkHit>();
        for (let offset = 0; offset < missingWinnerRows.length; offset += 500) {
          const chunk = missingWinnerRows.slice(offset, offset + 500);
          const idPh = chunk.map(() => "?").join(", ");
          const fullRows = this.driver.database
            .prepare(
              `SELECT chunk_id, root_key, rel_path, start_line, end_line, symbol_name, chunk_kind, content
               FROM codebase_chunks
               WHERE chunk_id IN (${idPh})`,
            )
            .all(...chunk) as Array<{
            chunk_id: string;
            root_key: string;
            rel_path: string;
            start_line: number;
            end_line: number;
            symbol_name: string;
            chunk_kind: string;
            content: string;
          }>;
          for (const row of fullRows) {
            hydratedById.set(row.chunk_id, {
              chunkId: row.chunk_id,
              rootKey: row.root_key,
              relPath: row.rel_path,
              startLine: row.start_line,
              endLine: row.end_line,
              symbolName: row.symbol_name,
              chunkKind: row.chunk_kind,
              content: row.content,
              score: 0,
            });
          }
        }

        topWinners.forEach(({ chunkId }, idx) => {
          const prev = rrfScores.get(chunkId);
          const row = prev?.row ?? hydratedById.get(chunkId);
          if (!row) return;
          rrfScores.set(chunkId, {
            score: (prev?.score ?? 0) + 1 / (60 + idx + 1),
            row,
          });
        });
      }
    }

    const hits = [...rrfScores.values()]
      .filter((item): item is { score: number; row: CodebaseChunkHit } => Boolean(item.row))
      .map((item) => ({ ...item.row, score: Number(item.score.toFixed(6)) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    return { hits, lexicalHitsCount, vectorHitsCount, coverage };
  }

  findImpactEdges(options: {
    rootKeys: readonly string[];
    targetPattern?: string;
    fromFile?: string;
    edgeKinds?: readonly CodebaseEdgeKind[];
    limit?: number;
  }): Array<CodebaseEdgeInput & { rootKey: string }> {
    if (options.rootKeys.length === 0) return [];
    const clauses: string[] = [`root_key IN (${options.rootKeys.map(() => "?").join(", ")})`];
    const params: Array<string | number> = [...options.rootKeys];

    if (options.fromFile) {
      clauses.push("from_file = ?");
      params.push(options.fromFile);
    }
    if (options.targetPattern) {
      clauses.push("(to_target LIKE ? OR from_symbol LIKE ?)");
      const pat = `%${options.targetPattern}%`;
      params.push(pat, pat);
    }
    if (options.edgeKinds && options.edgeKinds.length > 0) {
      clauses.push(`edge_kind IN (${options.edgeKinds.map(() => "?").join(", ")})`);
      params.push(...options.edgeKinds);
    }

    params.push(Math.max(1, Math.min(200, options.limit ?? 50)));
    const rows = this.driver.database
      .prepare(`SELECT * FROM codebase_edges WHERE ${clauses.join(" AND ")} LIMIT ?`)
      .all(...params) as Array<{
      edge_id: string;
      root_key: string;
      from_file: string;
      from_symbol: string;
      edge_kind: CodebaseEdgeKind;
      to_target: string;
      line: number;
    }>;

    return rows.map((r) => ({
      edgeId: r.edge_id,
      rootKey: r.root_key,
      fromFile: r.from_file,
      fromSymbol: r.from_symbol,
      edgeKind: r.edge_kind,
      toTarget: r.to_target,
      line: r.line,
    }));
  }
}

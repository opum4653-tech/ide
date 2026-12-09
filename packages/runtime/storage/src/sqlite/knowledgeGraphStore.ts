/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted in part from Mastra (`packages/core/src/knowledge/`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import type { SqliteDriver } from "./driver";

/**
 * Max parsed-vector cache entries per store instance. Each entry is a 384-float
 * array (~3 KB), so 8192 entries ≈ 24 MB — acceptable for the Electron main
 * process and large enough to cover typical workspace + user memory footprints.
 * LRU eviction keeps the cache bounded.
 */
const PARSED_VECTOR_CACHE_MAX = 8192;

/**
 * Sparse dot product summing ONLY over non-zero dimensions of the query vector.
 * Since all stored vectors are L2-normalized by `computeTextEmbedding` and
 * queries typically populate 10-50 of 384 dimensions, skipping zero query
 * entries preserves exact cosine similarity while reducing inner-loop work.
 */
function sparseDotProduct(
  qIndices: readonly number[],
  qValues: readonly number[],
  candidate: readonly number[],
): number {
  let dot = 0;
  for (let i = 0; i < qIndices.length; i += 1) {
    const dim = qIndices[i]!;
    if (dim < candidate.length) {
      dot += qValues[i]! * candidate[dim]!;
    }
  }
  return dot;
}

function extractSearchableFtsTokens(text: string): string {
  const expanded = text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_./\\:-]+/g, " ")
    .toLowerCase();
  const seen = new Set<string>();
  for (const raw of expanded.split(/[^a-z0-9]+/u)) {
    const tok = raw.trim();
    if (tok.length >= 2) seen.add(tok);
  }
  return [...seen].join(" ");
}

export interface KnowledgeRecallStats {
  vectorRowsScanned: number;
  vectorsParsedFromDb: number;
  vectorCacheHits: number;
  vectorCacheMisses: number;
  candidatesScored: number;
  lexicalCandidatesScanned: number;
}

export type KnowledgeOrigin = "verified" | "inferred";

export interface KnowledgeNodeRecord {
  nodeId: string;
  scopeKey: string;
  slug: string;
  title: string;
  origin: KnowledgeOrigin;
  sourceUrl?: string;
  verifiedAt?: string;
  confidence: number;
  body: string;
  tags: string[];
  updatedAt: string;
}

export interface KnowledgeEdgeRecord {
  edgeId: string;
  fromNodeId: string;
  toRef: string;
  relation: string;
  updatedAt: string;
}

export interface MemoryVectorRecord {
  vectorId: string;
  scopeKey: string;
  sourceKind: "knowledge" | "om" | "reflection";
  sourceId: string;
  vector: number[];
  textPreview: string;
  metadata: Record<string, unknown>;
  updatedAt: string;
}

const WIKILINK_RE = /\[\[([^\]]+)\]\]/g;

export function extractWikilinkRefs(markdown: string): string[] {
  const out = new Set<string>();
  for (const match of markdown.matchAll(WIKILINK_RE)) {
    const ref = match[1]?.trim();
    if (ref) out.add(ref);
  }
  return [...out];
}

export class KnowledgeGraphStore {
  /**
   * Parsed-vector cache keyed by `vector_id`. Avoids re-parsing the JSON-encoded
   * embedding on every semantic search (the dominant cost of `recallHybrid` for
   * scopes with many nodes). LRU-evicted and invalidated on every vector write.
   * Never stores raw text, secrets, or tenant-identifying data — only the
   * numeric embedding array, which is already persisted in SQLite.
   */
  private readonly parsedVectorCache = new Map<string, number[]>();
  private hasFtsTableCache: boolean | null = null;
  private lastRecallStats: KnowledgeRecallStats = {
    vectorRowsScanned: 0,
    vectorsParsedFromDb: 0,
    vectorCacheHits: 0,
    vectorCacheMisses: 0,
    candidatesScored: 0,
    lexicalCandidatesScanned: 0,
  };

  constructor(
    private readonly driver: SqliteDriver,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  getLastRecallStats(): KnowledgeRecallStats {
    return { ...this.lastRecallStats };
  }

  private hasFtsTable(): boolean {
    if (this.hasFtsTableCache !== null) return this.hasFtsTableCache;
    try {
      const row = this.driver.database
        .prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'knowledge_nodes_fts' LIMIT 1")
        .get() as { ok?: number } | undefined;
      this.hasFtsTableCache = Boolean(row?.ok);
    } catch {
      this.hasFtsTableCache = false;
    }
    return this.hasFtsTableCache;
  }

  private getParsedVector(vectorId: string, vectorJson: string): number[] {
    const cached = this.parsedVectorCache.get(vectorId);
    if (cached) {
      // Move to end (most-recently-used) for LRU semantics.
      this.parsedVectorCache.delete(vectorId);
      this.parsedVectorCache.set(vectorId, cached);
      return cached;
    }
    const parsed = JSON.parse(vectorJson || "[]") as number[];
    this.putParsedVector(vectorId, parsed);
    return parsed;
  }

  private putParsedVector(vectorId: string, vector: number[]): void {
    this.parsedVectorCache.set(vectorId, vector);
    while (this.parsedVectorCache.size > PARSED_VECTOR_CACHE_MAX) {
      const oldest = this.parsedVectorCache.keys().next().value;
      if (oldest === undefined) break;
      this.parsedVectorCache.delete(oldest);
    }
  }

  private invalidateParsedVector(vectorId: string): void {
    this.parsedVectorCache.delete(vectorId);
  }

  /** Test/reset hook: clears the parsed-vector cache. */
  __clearParsedVectorCacheForTest(): void {
    this.parsedVectorCache.clear();
  }

  upsertNode(input: {
    nodeId?: string;
    scopeKey: string;
    slug: string;
    title: string;
    origin: KnowledgeOrigin;
    sourceUrl?: string;
    verifiedAt?: string;
    confidence?: number;
    body: string;
    tags?: readonly string[];
    vector?: readonly number[];
  }): Promise<KnowledgeNodeRecord> {
    if (input.origin === "verified" && !input.sourceUrl?.trim()) {
      throw new Error("Verified knowledge nodes require provenance sourceUrl.");
    }
    return this.driver.runExclusive((database) => {
      const updatedAt = this.now();
      const existing = database
        .prepare("SELECT node_id FROM knowledge_nodes WHERE scope_key = ? AND slug = ?")
        .get(input.scopeKey, input.slug) as { node_id: string } | undefined;
      const nodeId = existing?.node_id ?? input.nodeId ?? `kn-${randomUUID()}`;
      const verifiedAt = input.origin === "verified" ? (input.verifiedAt ?? updatedAt) : input.verifiedAt ?? null;
      const confidence = Math.max(0, Math.min(1, input.confidence ?? (input.origin === "verified" ? 1 : 0.7)));
      const tags = [...new Set((input.tags ?? []).map((t) => t.trim()).filter(Boolean))];

      database
        .prepare(
          `INSERT INTO knowledge_nodes(node_id, scope_key, slug, title, origin, source_url, verified_at, confidence, body, tags_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(scope_key, slug) DO UPDATE SET
             title = excluded.title,
             origin = excluded.origin,
             source_url = excluded.source_url,
             verified_at = excluded.verified_at,
             confidence = excluded.confidence,
             body = excluded.body,
             tags_json = excluded.tags_json,
             updated_at = excluded.updated_at`,
        )
        .run(
          nodeId,
          input.scopeKey,
          input.slug,
          input.title,
          input.origin,
          input.sourceUrl ?? null,
          verifiedAt,
          confidence,
          input.body,
          JSON.stringify(tags),
          updatedAt,
        );

      database.prepare("DELETE FROM knowledge_edges WHERE from_node_id = ?").run(nodeId);
      const insEdge = database.prepare(
        "INSERT INTO knowledge_edges(edge_id, from_node_id, to_ref, relation, updated_at) VALUES (?, ?, ?, 'wikilink', ?)",
      );
      for (const ref of extractWikilinkRefs(input.body)) {
        insEdge.run(`ke-${randomUUID()}`, nodeId, ref, updatedAt);
      }

      if (this.hasFtsTable()) {
        const searchableTokens = extractSearchableFtsTokens(
          `${input.title} ${tags.join(" ")} ${input.body}`,
        );
        database.prepare("DELETE FROM knowledge_nodes_fts WHERE node_id = ?").run(nodeId);
        database
          .prepare(
            `INSERT INTO knowledge_nodes_fts(node_id, scope_key, title, body, tags_text, tokens)
             VALUES (?, ?, ?, ?, ?, ?)`,
          )
          .run(nodeId, input.scopeKey, input.title, input.body, tags.join(" "), searchableTokens);
      }

      if (input.vector && input.vector.length > 0) {
        const knowledgeVectorId = `kv:${nodeId}`;
        database
          .prepare(
            `INSERT INTO memory_vectors(vector_id, scope_key, source_kind, source_id, dims, vector_json, text_preview, metadata_json, updated_at)
             VALUES (?, ?, 'knowledge', ?, ?, ?, ?, ?, ?)
             ON CONFLICT(vector_id) DO UPDATE SET
               dims = excluded.dims,
               vector_json = excluded.vector_json,
               text_preview = excluded.text_preview,
               metadata_json = excluded.metadata_json,
               updated_at = excluded.updated_at`,
          )
          .run(
            knowledgeVectorId,
            input.scopeKey,
            nodeId,
            input.vector.length,
            JSON.stringify(input.vector),
            `${input.title}\n${input.body}`.slice(0, 400),
            JSON.stringify({ slug: input.slug, origin: input.origin, sourceUrl: input.sourceUrl }),
            updatedAt,
          );
        // Invalidate the parsed-vector cache so the next search re-parses the
        // updated embedding.
        this.invalidateParsedVector(knowledgeVectorId);
      }

      return {
        nodeId,
        scopeKey: input.scopeKey,
        slug: input.slug,
        title: input.title,
        origin: input.origin,
        ...(input.sourceUrl ? { sourceUrl: input.sourceUrl } : {}),
        ...(verifiedAt ? { verifiedAt } : {}),
        confidence,
        body: input.body,
        tags,
        updatedAt,
      };
    });
  }

  getNode(scopeKey: string, slug: string): KnowledgeNodeRecord | undefined {
    const row = this.driver.database
      .prepare("SELECT * FROM knowledge_nodes WHERE scope_key = ? AND slug = ?")
      .get(scopeKey, slug) as {
      node_id: string;
      scope_key: string;
      slug: string;
      title: string;
      origin: KnowledgeOrigin;
      source_url: string | null;
      verified_at: string | null;
      confidence: number;
      body: string;
      tags_json: string;
      updated_at: string;
    } | undefined;
    if (!row) return undefined;
    return {
      nodeId: row.node_id,
      scopeKey: row.scope_key,
      slug: row.slug,
      title: row.title,
      origin: row.origin,
      ...(row.source_url ? { sourceUrl: row.source_url } : {}),
      ...(row.verified_at ? { verifiedAt: row.verified_at } : {}),
      confidence: row.confidence,
      body: row.body,
      tags: JSON.parse(row.tags_json || "[]") as string[],
      updatedAt: row.updated_at,
    };
  }

  listNodes(scopeKey: string, origin?: KnowledgeOrigin): KnowledgeNodeRecord[] {
    const rows = (
      origin
        ? this.driver.database
            .prepare("SELECT * FROM knowledge_nodes WHERE scope_key = ? AND origin = ? ORDER BY updated_at DESC")
            .all(scopeKey, origin)
        : this.driver.database
            .prepare("SELECT * FROM knowledge_nodes WHERE scope_key = ? ORDER BY updated_at DESC")
            .all(scopeKey)
    ) as Array<{
      node_id: string;
      scope_key: string;
      slug: string;
      title: string;
      origin: KnowledgeOrigin;
      source_url: string | null;
      verified_at: string | null;
      confidence: number;
      body: string;
      tags_json: string;
      updated_at: string;
    }>;

    return rows.map((row) => ({
      nodeId: row.node_id,
      scopeKey: row.scope_key,
      slug: row.slug,
      title: row.title,
      origin: row.origin,
      ...(row.source_url ? { sourceUrl: row.source_url } : {}),
      ...(row.verified_at ? { verifiedAt: row.verified_at } : {}),
      confidence: row.confidence,
      body: row.body,
      tags: JSON.parse(row.tags_json || "[]") as string[],
      updatedAt: row.updated_at,
    }));
  }

  /**
   * Batch-load knowledge nodes by their node IDs. Used by recallHybrid to fetch
   * only the nodes referenced by semantic vector hits, instead of scanning all
   * nodes in the scope.
   */
  getNodesByIds(nodeIds: readonly string[]): KnowledgeNodeRecord[] {
    if (nodeIds.length === 0) return [];
    const results: KnowledgeNodeRecord[] = [];
    for (let offset = 0; offset < nodeIds.length; offset += 500) {
      const chunk = nodeIds.slice(offset, offset + 500);
      const placeholders = chunk.map(() => "?").join(", ");
      const rows = this.driver.database
        .prepare(`SELECT * FROM knowledge_nodes WHERE node_id IN (${placeholders})`)
        .all(...(chunk as string[])) as Array<{
        node_id: string;
        scope_key: string;
        slug: string;
        title: string;
        origin: KnowledgeOrigin;
        source_url: string | null;
        verified_at: string | null;
        confidence: number;
        body: string;
        tags_json: string;
        updated_at: string;
      }>;
      for (const row of rows) {
        results.push({
          nodeId: row.node_id,
          scopeKey: row.scope_key,
          slug: row.slug,
          title: row.title,
          origin: row.origin,
          ...(row.source_url ? { sourceUrl: row.source_url } : {}),
          ...(row.verified_at ? { verifiedAt: row.verified_at } : {}),
          confidence: row.confidence,
          body: row.body,
          tags: JSON.parse(row.tags_json || "[]") as string[],
          updatedAt: row.updated_at,
        });
      }
    }
    return results;
  }

  /**
   * Returns nodes whose title, tags, or body contains any of the provided
   * tokens (case-insensitive substring match). Used as a SQL-level pre-filter
   * for the lexical fallback in recallHybrid, so that only candidate nodes are
   * loaded into application memory and tokenized.
   */
  listNodesContainingAny(
    scopeKeys: readonly string[],
    tokens: readonly string[],
    maxCandidates = 64,
  ): string[] {
    if (scopeKeys.length === 0 || tokens.length === 0) {
      this.lastRecallStats.lexicalCandidatesScanned = 0;
      return [];
    }
    const cleanTokens = [
      ...new Set(
        tokens
          .map((t) => t.replace(/[^a-z0-9]/gi, "").toLowerCase())
          .filter((t) => t.length >= 2),
      ),
    ];
    if (cleanTokens.length === 0) {
      this.lastRecallStats.lexicalCandidatesScanned = 0;
      return [];
    }

    const scopePlaceholders = scopeKeys.map(() => "?").join(", ");
    const cap = Math.max(8, Math.min(500, Math.round(maxCandidates)));

    if (this.hasFtsTable()) {
      const matchExpr = cleanTokens.map((t) => `"${t}"`).join(" OR ");
      const rows = this.driver.database
        .prepare(
          `SELECT node_id FROM knowledge_nodes_fts
           WHERE scope_key IN (${scopePlaceholders})
             AND knowledge_nodes_fts MATCH ?
           ORDER BY bm25(knowledge_nodes_fts)
           LIMIT ?`,
        )
        .all(...scopeKeys, matchExpr, cap) as Array<{ node_id: string }>;
      this.lastRecallStats.lexicalCandidatesScanned = rows.length;
      return rows.map((r) => r.node_id);
    }

    const tokenConditions: string[] = [];
    const params: unknown[] = [...scopeKeys];
    for (const tok of cleanTokens) {
      const pattern = `%${tok}%`;
      tokenConditions.push("title LIKE ?");
      params.push(pattern);
      tokenConditions.push("body LIKE ?");
      params.push(pattern);
      tokenConditions.push("tags_json LIKE ?");
      params.push(pattern);
    }
    params.push(cap);
    const rows = this.driver.database
      .prepare(
        `SELECT node_id FROM knowledge_nodes
         WHERE scope_key IN (${scopePlaceholders})
           AND (${tokenConditions.join(" OR ")})
         LIMIT ?`,
      )
      .all(...(params as string[])) as Array<{ node_id: string }>;
    this.lastRecallStats.lexicalCandidatesScanned = rows.length;
    return rows.map((r) => r.node_id);
  }

  listEdgesFrom(fromNodeId: string): KnowledgeEdgeRecord[] {
    const rows = this.driver.database
      .prepare("SELECT * FROM knowledge_edges WHERE from_node_id = ?")
      .all(fromNodeId) as Array<{
      edge_id: string;
      from_node_id: string;
      to_ref: string;
      relation: string;
      updated_at: string;
    }>;
    return rows.map((r) => ({
      edgeId: r.edge_id,
      fromNodeId: r.from_node_id,
      toRef: r.to_ref,
      relation: r.relation,
      updatedAt: r.updated_at,
    }));
  }

  /**
   * Batch-load edges for multiple source nodes in a single query. Returns a map
   * keyed by from_nodeId, so callers avoid N+1 queries when building candidate
   * linked refs.
   */
  listEdgesFromNodes(nodeIds: readonly string[]): Map<string, KnowledgeEdgeRecord[]> {
    const edgesByNode = new Map<string, KnowledgeEdgeRecord[]>();
    if (nodeIds.length === 0) return edgesByNode;
    const placeholders = nodeIds.map(() => "?").join(", ");
    const rows = this.driver.database
      .prepare(`SELECT * FROM knowledge_edges WHERE from_node_id IN (${placeholders})`)
      .all(...(nodeIds as string[])) as Array<{
      edge_id: string;
      from_node_id: string;
      to_ref: string;
      relation: string;
      updated_at: string;
    }>;
    for (const r of rows) {
      const list = edgesByNode.get(r.from_node_id);
      const record = {
        edgeId: r.edge_id,
        fromNodeId: r.from_node_id,
        toRef: r.to_ref,
        relation: r.relation,
        updatedAt: r.updated_at,
      };
      if (list) list.push(record);
      else edgesByNode.set(r.from_node_id, [record]);
    }
    return edgesByNode;
  }

  upsertMemoryVector(input: {
    vectorId: string;
    scopeKey: string;
    sourceKind: "knowledge" | "om" | "reflection";
    sourceId: string;
    vector: readonly number[];
    textPreview: string;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    return this.driver.runExclusive((database) => {
      database
        .prepare(
          `INSERT INTO memory_vectors(vector_id, scope_key, source_kind, source_id, dims, vector_json, text_preview, metadata_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(vector_id) DO UPDATE SET
             dims = excluded.dims,
             vector_json = excluded.vector_json,
             text_preview = excluded.text_preview,
             metadata_json = excluded.metadata_json,
             updated_at = excluded.updated_at`,
        )
        .run(
          input.vectorId,
          input.scopeKey,
          input.sourceKind,
          input.sourceId,
          input.vector.length,
          JSON.stringify(input.vector),
          input.textPreview.slice(0, 500),
          JSON.stringify(input.metadata ?? {}),
          this.now(),
        );
      // Invalidate the parsed-vector cache so the next search re-parses the
      // updated embedding.
      this.invalidateParsedVector(input.vectorId);
    });
  }

  searchSemanticVectors(options: {
    scopeKeys: readonly string[];
    queryVector: readonly number[];
    sourceKinds?: readonly ("knowledge" | "om" | "reflection")[];
    limit?: number;
  }): Array<MemoryVectorRecord & { score: number }> {
    this.lastRecallStats.vectorRowsScanned = 0;
    this.lastRecallStats.vectorsParsedFromDb = 0;
    this.lastRecallStats.vectorCacheHits = 0;
    this.lastRecallStats.vectorCacheMisses = 0;
    this.lastRecallStats.candidatesScored = 0;

    if (options.scopeKeys.length === 0 || options.queryVector.length === 0) return [];

    // Extract non-zero query dimensions once so inner dot products skip all ~90% zeros.
    const qIndices: number[] = [];
    const qValues: number[] = [];
    for (let i = 0; i < options.queryVector.length; i += 1) {
      const val = options.queryVector[i]!;
      if (val !== 0) {
        qIndices.push(i);
        qValues.push(val);
      }
    }
    if (qIndices.length === 0) return [];

    const clauses: string[] = [`scope_key IN (${options.scopeKeys.map(() => "?").join(", ")})`];
    const params: unknown[] = [...options.scopeKeys];
    if (options.sourceKinds && options.sourceKinds.length > 0) {
      clauses.push(`source_kind IN (${options.sourceKinds.map(() => "?").join(", ")})`);
      params.push(...options.sourceKinds);
    }

    // Phase 1: covering-index scan of vector_id only (zero text_preview,
    // metadata_json, or vector_json table-page reads on warm cache).
    const idRows = this.driver.database
      .prepare(
        `SELECT vector_id
         FROM memory_vectors WHERE ${clauses.join(" AND ")}
         ORDER BY updated_at DESC LIMIT 1000`,
      )
      .all(...(params as string[])) as Array<{ vector_id: string }>;

    this.lastRecallStats.vectorRowsScanned = idRows.length;
    if (idRows.length === 0) return [];

    // Phase 2: resolve missing embeddings in chunked batches of <= 500 IDs.
    const missingIds: string[] = [];
    for (const r of idRows) {
      if (this.parsedVectorCache.has(r.vector_id)) {
        this.lastRecallStats.vectorCacheHits += 1;
      } else {
        this.lastRecallStats.vectorCacheMisses += 1;
        missingIds.push(r.vector_id);
      }
    }
    if (missingIds.length > 0) {
      for (let offset = 0; offset < missingIds.length; offset += 500) {
        const chunk = missingIds.slice(offset, offset + 500);
        const placeholders = chunk.map(() => "?").join(", ");
        const vectorRows = this.driver.database
          .prepare(`SELECT vector_id, vector_json FROM memory_vectors WHERE vector_id IN (${placeholders})`)
          .all(...chunk) as Array<{ vector_id: string; vector_json: string }>;
        for (const vr of vectorRows) {
          this.getParsedVector(vr.vector_id, vr.vector_json);
          this.lastRecallStats.vectorsParsedFromDb += 1;
        }
      }
    }

    // Phase 3: score using sparse dot product without allocating full row objects
    // or calling JSON.parse(metadata_json) for non-winning candidates.
    const scored: Array<{ vectorId: string; score: number }> = [];
    for (const r of idRows) {
      const vec = this.parsedVectorCache.get(r.vector_id);
      if (!vec) continue;
      this.lastRecallStats.candidatesScored += 1;
      const score = sparseDotProduct(qIndices, qValues, vec);
      if (score > 0.05) {
        scored.push({ vectorId: r.vector_id, score });
      }
    }
    if (scored.length === 0) return [];

    const limit = Math.max(1, Math.min(50, options.limit ?? 8));
    scored.sort((a, b) => b.score - a.score);
    const winners = scored.slice(0, limit);

    // Phase 4: hydrate metadata/text_preview ONLY for the <= limit winners.
    const winnerIds = winners.map((w) => w.vectorId);
    const winnerPlaceholders = winnerIds.map(() => "?").join(", ");
    const hydratedRows = this.driver.database
      .prepare(
        `SELECT vector_id, scope_key, source_kind, source_id, text_preview, metadata_json, updated_at
         FROM memory_vectors WHERE vector_id IN (${winnerPlaceholders})`,
      )
      .all(...winnerIds) as Array<{
      vector_id: string;
      scope_key: string;
      source_kind: "knowledge" | "om" | "reflection";
      source_id: string;
      text_preview: string;
      metadata_json: string;
      updated_at: string;
    }>;

    const rowById = new Map<string, (typeof hydratedRows)[number]>();
    for (const hr of hydratedRows) rowById.set(hr.vector_id, hr);

    const results: Array<MemoryVectorRecord & { score: number }> = [];
    for (const w of winners) {
      const hr = rowById.get(w.vectorId);
      if (!hr) continue;
      results.push({
        vectorId: hr.vector_id,
        scopeKey: hr.scope_key,
        sourceKind: hr.source_kind,
        sourceId: hr.source_id,
        vector: this.parsedVectorCache.get(hr.vector_id) ?? [],
        textPreview: hr.text_preview,
        metadata: JSON.parse(hr.metadata_json || "{}") as Record<string, unknown>,
        updatedAt: hr.updated_at,
        score: w.score,
      });
    }
    return results;
  }
}

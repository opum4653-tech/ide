/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra & Letta memory provenance models:
 *  Copyright (c) 2025 Kepler Software, Inc. — Apache 2.0.
 *--------------------------------------------------------------------------------------------*/

import { resolve } from "node:path";
import type {
  KnowledgeEdgeRecord,
  KnowledgeGraphStore,
  KnowledgeNodeRecord,
  KnowledgeOrigin,
} from "@app/storage";
import { computeTextEmbedding, tokenizeSemanticIdentifiers } from "../../context/codebaseIndexer";

export interface RecalledKnowledgeHit {
  id: string;
  scopeKey: string;
  sourceKind: "knowledge" | "om" | "reflection";
  title: string;
  origin: KnowledgeOrigin | "memory";
  sourceUrl?: string;
  verifiedAt?: string;
  confidence: number;
  snippet: string;
  linkedRefs: string[];
  score: number;
}

export function normalizeWorkspaceScope(cwd: string): string {
  const clean = cwd.trim();
  return clean ? `workspace:${resolve(clean)}` : "workspace:default";
}

export function slugifyKnowledgeTitle(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return base || "knowledge-entry";
}

const MIN_RECALL_SCORE = 0.25;

/**
 * Max tokenized-text cache entries. Each entry is a string[] for one knowledge
 * node's title+tags+body text. Keyed by `nodeId:updatedAt` so a node update
 * (which bumps updatedAt) naturally bypasses the stale entry without explicit
 * invalidation. Bounded LRU eviction keeps memory usage predictable.
 */
const TOKENIZED_TEXT_CACHE_MAX = 4096;

// Common English function words and generic verbs that frequently co-occur across
// unrelated documents. Excluded from lexical-overlap scoring so a single shared
// generic word (e.g. "update", "run", "use") cannot push irrelevant content over
// the recall threshold. Domain-specific identifiers are never filtered.
const LEXICAL_STOPWORDS = new Set([
  "the", "and", "for", "with", "from", "that", "this", "these", "those",
  "have", "has", "had", "are", "was", "were", "been", "being", "be", "is",
  "use", "used", "using", "uses", "run", "runs", "running", "ran",
  "make", "makes", "made", "making", "get", "gets", "got", "getting",
  "set", "sets", "setting", "all", "any", "not", "but", "can", "will",
  "may", "should", "would", "could", "into", "out", "off", "over", "under",
  "between", "within", "without", "about", "after", "before", "during",
  "through", "across", "along", "around", "behind", "below", "beside",
  "beyond", "near", "upon", "update", "updates", "updated", "updating",
  "when", "where", "which", "who", "whom", "whose", "how", "why", "what",
  "than", "then", "there", "here", "such", "also", "more", "most", "some",
  "each", "every", "both", "few", "many", "much", "other", "another",
  "your", "you", "they", "them", "their", "its", "our", "ours",
  "new", "old", "good", "bad", "big", "small", "high", "low", "long",
  "first", "last", "next", "previous", "current", "same", "different",
]);

function confidenceWeight(confidence: number | undefined): number {
  const c = typeof confidence === "number" && Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : 0.7;
  return 0.7 + 0.3 * c;
}

export class KnowledgeService {
  /**
   * Tokenized-text cache for lexical overlap scoring. Keyed by
   * `nodeId:updatedAt`; a node content update bumps `updatedAt` so the stale
   * entry is never reused. Stores a Set for O(1) membership checks against the
   * query token set, avoiding repeated regex tokenization and Set construction
   * on every recall.
   */
  private readonly tokenizedTextCache = new Map<string, Set<string>>();

  constructor(private readonly store: KnowledgeGraphStore) {}

  /** Test/reset hook: clears the tokenized-text cache. */
  __clearTokenizedTextCacheForTest(): void {
    this.tokenizedTextCache.clear();
  }

  private getTokenizedNodeTextSet(node: KnowledgeNodeRecord): Set<string> {
    const key = `${node.nodeId}:${node.updatedAt}`;
    const cached = this.tokenizedTextCache.get(key);
    if (cached) {
      this.tokenizedTextCache.delete(key);
      this.tokenizedTextCache.set(key, cached);
      return cached;
    }
    const tokens = new Set(
      tokenizeSemanticIdentifiers(`${node.title} ${node.tags.join(" ")} ${node.body}`),
    );
    this.tokenizedTextCache.set(key, tokens);
    while (this.tokenizedTextCache.size > TOKENIZED_TEXT_CACHE_MAX) {
      const oldest = this.tokenizedTextCache.keys().next().value;
      if (oldest === undefined) break;
      this.tokenizedTextCache.delete(oldest);
    }
    return tokens;
  }

  async upsertKnowledge(input: {
    scopeKey: string;
    slug?: string;
    title: string;
    origin: KnowledgeOrigin;
    sourceUrl?: string;
    verifiedAt?: string;
    confidence?: number;
    body: string;
    tags?: readonly string[];
  }): Promise<KnowledgeNodeRecord> {
    if (input.origin === "verified" && !input.sourceUrl?.trim()) {
      throw new Error("Verified knowledge requires a sourceUrl proving provenance.");
    }
    const slug = input.slug?.trim() || slugifyKnowledgeTitle(input.title);
    const vector = computeTextEmbedding(`${input.title}\n${(input.tags ?? []).join(" ")}\n${input.body}`);
    return this.store.upsertNode({
      scopeKey: input.scopeKey,
      slug,
      title: input.title.trim(),
      origin: input.origin,
      ...(input.sourceUrl ? { sourceUrl: input.sourceUrl.trim() } : {}),
      ...(input.verifiedAt ? { verifiedAt: input.verifiedAt } : {}),
      ...(input.confidence !== undefined ? { confidence: input.confidence } : {}),
      body: input.body.trim(),
      tags: input.tags,
      vector,
    });
  }

  async indexObservationalSummary(scopeKey: string, omId: string, observations: string): Promise<void> {
    const clean = observations.trim();
    if (!clean) return;
    await this.store.upsertMemoryVector({
      vectorId: `om:${scopeKey}:${omId}`,
      scopeKey,
      sourceKind: "om",
      sourceId: omId,
      vector: computeTextEmbedding(clean),
      textPreview: clean.slice(0, 500),
      metadata: { omId },
    });
  }

  async indexReflectionSummary(
    scopeKey: string,
    reflectionId: string,
    summaryText: string,
    metadata: Record<string, unknown> = {},
  ): Promise<void> {
    const clean = summaryText.trim();
    if (!clean) return;
    await this.store.upsertMemoryVector({
      vectorId: `refl:${scopeKey}:${reflectionId}`,
      scopeKey,
      sourceKind: "reflection",
      sourceId: reflectionId,
      vector: computeTextEmbedding(clean),
      textPreview: clean.slice(0, 500),
      metadata,
    });
  }

  getConnectedGraph(scopeKey: string, slug: string): {
    node?: KnowledgeNodeRecord;
    edges: KnowledgeEdgeRecord[];
    linkedNodes: KnowledgeNodeRecord[];
  } {
    const node = this.store.getNode(scopeKey, slug);
    if (!node) return { edges: [], linkedNodes: [] };
    const edges = this.store.listEdgesFrom(node.nodeId);
    const allNodes = this.store.listNodes(scopeKey);
    const linkedNodes: KnowledgeNodeRecord[] = [];
    for (const edge of edges) {
      const refLower = edge.toRef.toLowerCase();
      const match = allNodes.find(
        (n) => n.slug.toLowerCase() === refLower || n.title.toLowerCase() === refLower,
      );
      if (match && !linkedNodes.some((x) => x.nodeId === match.nodeId)) {
        linkedNodes.push(match);
      }
    }
    return { node, edges, linkedNodes };
  }

  recallHybrid(scopeKeys: readonly string[], query: string, limit = 6): RecalledKnowledgeHit[] {
    const cleanQuery = query.trim();
    if (!cleanQuery || scopeKeys.length === 0) return [];
    const queryVector = computeTextEmbedding(cleanQuery);
    const queryTokens = new Set(tokenizeSemanticIdentifiers(cleanQuery));

    const vectorHits = this.store.searchSemanticVectors({
      scopeKeys,
      queryVector,
      sourceKinds: ["knowledge", "om", "reflection"],
      limit: limit * 3,
    });

    // Phase 1: gather candidate node IDs from semantic vector hits.
    const knowledgeHitIds = new Set<string>();
    for (const vh of vectorHits) {
      if (vh.sourceKind === "knowledge") {
        knowledgeHitIds.add(vh.sourceId);
      }
    }

    // Phase 2: SQL-level lexical pre-filter — load only node IDs whose
    // title/body/tags contain any non-stopword query token. This avoids
    // scanning all scope nodes and avoids loading full node bodies here
    // (they are loaded once below via getNodesByIds).
    const lexicalTokens: string[] = [];
    for (const tok of queryTokens) {
      if (!LEXICAL_STOPWORDS.has(tok)) lexicalTokens.push(tok);
    }
    const maxLexicalCandidates = Math.max(48, limit * 8);
    const lexicalNodeIds = this.store.listNodesContainingAny(
      scopeKeys,
      lexicalTokens,
      maxLexicalCandidates,
    );

    // Phase 3: batch-load knowledge nodes for both vector hits and
    // bounded lexical-pre-filtered candidates in a single query.
    const allNodeIds = new Set<string>([...knowledgeHitIds, ...lexicalNodeIds]);
    const nodeById = new Map<string, KnowledgeNodeRecord>();
    for (const node of this.store.getNodesByIds([...allNodeIds])) {
      nodeById.set(node.nodeId, node);
    }

    const candidates = new Map<string, RecalledKnowledgeHit>();

    for (const vh of vectorHits) {
      if (vh.sourceKind === "knowledge") {
        const node = nodeById.get(vh.sourceId);
        if (!node) continue;
        const provenanceBoost = node.origin === "verified" && vh.score >= 0.2 ? 0.14 : 0;
        const weighted = (vh.score + provenanceBoost) * confidenceWeight(node.confidence);
        candidates.set(node.nodeId, {
          id: node.nodeId,
          scopeKey: node.scopeKey,
          sourceKind: "knowledge",
          title: node.title,
          origin: node.origin,
          sourceUrl: node.sourceUrl,
          verifiedAt: node.verifiedAt,
          confidence: node.confidence,
          snippet: node.body.slice(0, 420),
          linkedRefs: [],
          score: Number(weighted.toFixed(4)),
        });
      } else {
        const conf = vh.sourceKind === "reflection" ? 0.8 : 0.72;
        candidates.set(vh.vectorId, {
          id: vh.vectorId,
          scopeKey: vh.scopeKey,
          sourceKind: vh.sourceKind,
          title: vh.sourceKind === "om" ? "Session Observation" : "Consolidated Reflection",
          origin: "memory",
          confidence: conf,
          snippet: vh.textPreview,
          linkedRefs: [],
          score: Number((vh.score * confidenceWeight(conf)).toFixed(4)),
        });
      }
    }

    // Lexical fallback / exact tag & title matching — only over pre-filtered nodes.
    const lexicalTokenSet = new Set(lexicalTokens);
    for (const nodeId of lexicalNodeIds) {
      const node = nodeById.get(nodeId);
      if (!node) continue;
      const textTokenSet = this.getTokenizedNodeTextSet(node);
      let overlap = 0;
      // Iterate the smaller query-token set; membership in the cached node
      // token Set is O(1).
      for (const tok of lexicalTokenSet) {
        if (textTokenSet.has(tok)) overlap += 1;
      }
      if (overlap === 0) continue;
      const lexicalScore =
        (Math.min(0.95, overlap * 0.18) + (node.origin === "verified" ? 0.14 : 0)) *
        confidenceWeight(node.confidence);
      const existing = candidates.get(node.nodeId);
      if (existing) {
        existing.score = Number(Math.max(existing.score, existing.score * 0.6 + lexicalScore).toFixed(4));
      } else {
        candidates.set(node.nodeId, {
          id: node.nodeId,
          scopeKey: node.scopeKey,
          sourceKind: "knowledge",
          title: node.title,
          origin: node.origin,
          sourceUrl: node.sourceUrl,
          verifiedAt: node.verifiedAt,
          confidence: node.confidence,
          snippet: node.body.slice(0, 420),
          linkedRefs: [],
          score: Number(lexicalScore.toFixed(4)),
        });
      }
    }

    const sorted = [...candidates.values()]
      .filter((h) => h.score >= MIN_RECALL_SCORE)
      .sort((a, b) => b.score - a.score);

    const deduped: RecalledKnowledgeHit[] = [];
    const seenSnippets = new Set<string>();
    for (const hit of sorted) {
      const fp = hit.snippet.toLowerCase().replace(/\s+/g, " ").trim().slice(0, 140);
      if (fp && seenSnippets.has(fp)) continue;
      if (fp) seenSnippets.add(fp);
      deduped.push(hit);
      if (deduped.length >= limit) break;
    }

    // Phase 4: hydrate linkedRefs ONLY for the final deduped knowledge winners.
    const winningKnowledgeIds = deduped
      .filter((h) => h.sourceKind === "knowledge")
      .map((h) => h.id);
    if (winningKnowledgeIds.length > 0) {
      const edgesByNode = this.store.listEdgesFromNodes(winningKnowledgeIds);
      for (const hit of deduped) {
        if (hit.sourceKind === "knowledge") {
          hit.linkedRefs = (edgesByNode.get(hit.id) ?? []).map((e) => e.toRef);
        }
      }
    }
    return deduped;
  }

  formatRecalledXml(hits: readonly RecalledKnowledgeHit[]): string {
    if (hits.length === 0) return "";
    const lines = ["<recalledKnowledge>"];
    for (const h of hits) {
      const badge =
        h.origin === "verified"
          ? `[VERIFIED sourceUrl="${h.sourceUrl ?? ""}" verifiedAt="${h.verifiedAt ?? ""}" confidence=${h.confidence.toFixed(2)}]`
          : h.origin === "inferred"
            ? `[INFERRED confidence=${h.confidence.toFixed(2)}]`
            : `[${h.sourceKind.toUpperCase()} confidence=${h.confidence.toFixed(2)}]`;
      const links = h.linkedRefs.length > 0 ? ` refs=[${h.linkedRefs.join(", ")}]` : "";
      lines.push(`- ${badge} (${h.scopeKey}) ${h.title}${links}: ${h.snippet.replace(/\s+/g, " ").trim()}`);
    }
    lines.push("</recalledKnowledge>");
    return lines.join("\n");
  }
}

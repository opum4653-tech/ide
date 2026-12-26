/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeStorage, openStorage, type OpenStorageResult } from "@app/storage";
import { afterEach, describe, expect, it } from "vitest";
import { product } from "@app/product";
import type { BrainSignalCategory } from "@app/storage";
import { createBrainStorageFromDriver } from "../../../../node/brain/runtimeStore";
import {
  clearEmbeddingCache,
  computeTextEmbedding,
  getEmbeddingCacheStats,
} from "../../../../../../code/electronMain/host/context/codebaseIndexer";
import { KnowledgeService, normalizeWorkspaceScope } from "../../../../node/brain/memory/knowledgeService";
import { ObservationalMemoryEngine } from "../../../../node/brain/memory/observationalMemory";
import { runMemoryReflectionConsolidation } from "../../../../node/brain/memory/reflectionJob";
import { createSemanticRecallProcessor } from "../../../../node/brain/memory/semanticRecall";
import { WorkingMemoryManager } from "../../../../node/brain/memory/workingMemory";

const tempDirs: string[] = [];

function makeTempDir(prefix = "app-know-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function openTempBrain(): Promise<{ opened: OpenStorageResult; knowledge: KnowledgeService; bundle: ReturnType<typeof createBrainStorageFromDriver> }> {
  const dir = makeTempDir("app-know-db-");
  const opened = await openStorage({ filePath: join(dir, "brain.sqlite"), appVersion: "test" });
  const bundle = createBrainStorageFromDriver(opened.driver);
  return { opened, bundle, knowledge: new KnowledgeService(bundle.knowledge) };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("P3.4 Scoped Provenance Knowledge, SemanticRecall & /dream Reflection", () => {
  it("enforces verified sourceUrl provenance, isolates workspace scopes, and traverses wikilinks", async () => {
    const { opened, knowledge } = await openTempBrain();
    try {
      await expect(
        knowledge.upsertKnowledge({
          scopeKey: "user",
          title: "Missing provenance",
          origin: "verified",
          body: "Should fail without sourceUrl",
        }),
      ).rejects.toThrow(/sourceUrl/i);

      const wsA = normalizeWorkspaceScope("C:/repos/alpha");
      const wsB = normalizeWorkspaceScope("C:/repos/beta");

      await knowledge.upsertKnowledge({
        scopeKey: wsA,
        slug: "sqlite-wal-policy",
        title: "SQLite WAL Policy",
        origin: "verified",
        sourceUrl: "https://sqlite.org/wal.html",
        body: "Always enable WAL mode and refer to [[connection-pooling]].",
        tags: ["sqlite", "wal"],
      });
      await knowledge.upsertKnowledge({
        scopeKey: wsA,
        slug: "connection-pooling",
        title: "Connection Pooling",
        origin: "inferred",
        confidence: 0.72,
        body: "Use runExclusive for write serialization across Electron workers.",
        tags: ["sqlite"],
      });
      await knowledge.upsertKnowledge({
        scopeKey: wsB,
        slug: "redis-policy",
        title: "Redis Eviction Policy",
        origin: "verified",
        sourceUrl: "https://redis.io/docs/eviction",
        body: "Use allkeys-lru in beta cache.",
      });

      const graph = knowledge.getConnectedGraph(wsA, "sqlite-wal-policy");
      expect(graph.linkedNodes.map((n) => n.slug)).toContain("connection-pooling");

      const hitsA = knowledge.recallHybrid(["user", wsA], "sqlite wal write serialization", 5);
      expect(hitsA.some((h) => h.title === "SQLite WAL Policy" && h.origin === "verified")).toBe(true);
      expect(hitsA.some((h) => h.title === "Redis Eviction Policy")).toBe(false);

      const processor = createSemanticRecallProcessor(knowledge);
      const signals: Array<{ category: BrainSignalCategory; tagName?: string; contents: string }> = [];
      await processor.processInput?.({
        threadId: "t1",
        sessionId: "s1",
        cwd: "C:/repos/alpha",
        runId: "r1",
        retryCount: 0,
        systemPrompt: "sys",
        prompt: "How should we configure sqlite WAL mode?",
        state: {},
        abort: () => {
          throw new Error("aborted");
        },
        messages: [{ role: "user", content: "How should we configure sqlite WAL mode?", timestamp: Date.now() }],
        sendSignal: async (sig) => {
          signals.push(sig);
        },
      });
      expect(signals).toHaveLength(1);
      expect(signals[0]?.tagName).toBe("recalledKnowledge");
      expect(signals[0]?.contents).toContain('[VERIFIED sourceUrl="https://sqlite.org/wal.html"');
    } finally {
      await closeStorage(opened);
    }
  });

  it("consolidates /memories markdown, OM observations, and fixed lessons via /dream reflection", async () => {
    const wsDir = makeTempDir("dream-ws-");
    const userMemDir = makeTempDir("dream-user-");
    mkdirSync(join(wsDir, product.dataFolderName, "memories"), { recursive: true });

    writeFileSync(
      join(userMemDir, "coding-style.md"),
      "# TypeScript Strict Rules\nNever introduce manual raw hex color codes in UI stylesheets.\n",
    );
    writeFileSync(
      join(wsDir, product.dataFolderName, "memories", "build-notes.md"),
      "# Electron Build Quirk\nAlways run pnpm.cmd run build after modifying preload contracts.\n",
    );

    const { opened, bundle, knowledge } = await openTempBrain();
    try {
      const om = new ObservationalMemoryEngine(bundle.observationalMemory, {
        bufferTokens: 50,
        messageTokens: 80,
        retentionTailMessages: 1,
        modelInvoker: async () => "<observations>\n* Fixed Windows junction path traversal check in paths.ts\n</observations>",
      });
      await om.processTurnMessages({
        scopeKey: "thread:tdream",
        threadId: "tdream",
        messages: [
          { role: "user", content: "Fix junction path traversal check ".repeat(15), timestamp: 1000 },
          { role: "user", content: "Fixed lstatSync symlink resolution in paths.ts ".repeat(15), timestamp: 2000 },
          { role: "user", content: "Verified tests pass for paths.ts ".repeat(15), timestamp: 3000 },
        ],
      });

      const wm = new WorkingMemoryManager(bundle.threadState);
      await wm.update("tdream", {
        appendNote: "Verify preload allowlist before testing IPC channels",
        recentFailures: [{ tool: "tsc", summary: "TS2339 on peekBrainStorage", at: Date.now() }],
      });

      const report = await runMemoryReflectionConsolidation({
        knowledge,
        omStore: bundle.observationalMemory,
        workingMemory: wm,
        cwd: wsDir,
        threadId: "tdream",
        userMemoryRoot: userMemDir,
      });

      expect(report.scannedFiles).toBe(2);
      expect(report.omVectorsIndexed).toBe(1);
      expect(report.consolidatedNodes).toBeGreaterThanOrEqual(4);

      const recalled = knowledge.recallHybrid(["user", normalizeWorkspaceScope(wsDir)], "Windows junction path traversal paths.ts", 5);
      expect(recalled.length).toBeGreaterThan(0);

      // Unrelated noise query should be filtered by MIN_RECALL_SCORE rather than dumping low-relevance hits
      const unrelated = knowledge.recallHybrid(["user", normalizeWorkspaceScope(wsDir)], "quantum photosynthesis orchestration", 5);
      expect(unrelated).toEqual([]);
    } finally {
      await closeStorage(opened);
    }
  });
});

describe("P1 Recall Quality Matrix — precision, rare identifiers, dedup, provenance", () => {
  function makeScope(): string {
    return normalizeWorkspaceScope(makeTempDir("app-recall-ws-"));
  }

  async function makeKnowledge(): Promise<{ opened: OpenStorageResult; knowledge: KnowledgeService }> {
    const dir = makeTempDir("app-recall-db-");
    const opened = await openStorage({ filePath: join(dir, "brain.sqlite"), appVersion: "test" });
    const bundle = createBrainStorageFromDriver(opened.driver);
    return { opened, knowledge: new KnowledgeService(bundle.knowledge) };
  }

  it("recalls a single rare identifier even when vector cosine is low", async () => {
    const { opened, knowledge } = await makeKnowledge();
    try {
      const scope = makeScope();
      await knowledge.upsertKnowledge({
        scopeKey: scope,
        title: "FNV Hash Helper",
        origin: "verified",
        sourceUrl: "https://example.com/fnv",
        body: "The fnv1aHash32 function computes a 32-bit FNV-1a hash for embedding indices.",
        tags: ["hashing", "embedding"],
      });

      // Single rare identifier query — lexical overlap must rescue it from low vector score
      const hits = knowledge.recallHybrid([scope], "fnv1aHash32", 5);
      expect(hits.length).toBeGreaterThan(0);
      expect(hits[0]!.title).toBe("FNV Hash Helper");
    } finally {
      await closeStorage(opened);
    }
  });

  it("does not let provenance boost push unrelated verified content above threshold", async () => {
    const { opened, knowledge } = await makeKnowledge();
    try {
      const scope = makeScope();
      await knowledge.upsertKnowledge({
        scopeKey: scope,
        title: "Database Connection Pool",
        origin: "verified",
        sourceUrl: "https://example.com/db-pool",
        body: "Use a connection pool with runExclusive for write serialization in Electron workers.",
        tags: ["database", "pool"],
      });

      // Query about an unrelated topic — verified provenance must not rescue it
      const hits = knowledge.recallHybrid([scope], "kubernetes pod autoscaling strategy", 5);
      expect(hits).toEqual([]);
    } finally {
      await closeStorage(opened);
    }
  });

  it("dedupes near-identical snippets and ranks higher-confidence entries first", async () => {
    const { opened, knowledge } = await makeKnowledge();
    try {
      const scope = makeScope();
      const body = "Always use runExclusive for SQLite write serialization to avoid WAL lock contention.";
      await knowledge.upsertKnowledge({
        scopeKey: scope,
        title: "SQLite Write Serialization A",
        origin: "verified",
        sourceUrl: "https://example.com/sqlite-a",
        confidence: 0.95,
        body,
        tags: ["sqlite"],
      });
      await knowledge.upsertKnowledge({
        scopeKey: scope,
        title: "SQLite Write Serialization B",
        origin: "inferred",
        confidence: 0.5,
        body,
        tags: ["sqlite"],
      });

      const hits = knowledge.recallHybrid([scope], "sqlite write serialization runExclusive", 5);
      // Only one of the two near-identical entries should survive dedup
      expect(hits.length).toBeLessThanOrEqual(1);
      if (hits.length > 0) {
        expect(hits[0]!.confidence).toBeGreaterThanOrEqual(0.9);
      }
    } finally {
      await closeStorage(opened);
    }
  });

  it("filters low-confidence contradictory outdated entries when a verified entry exists", async () => {
    const { opened, knowledge } = await makeKnowledge();
    try {
      const scope = makeScope();
      await knowledge.upsertKnowledge({
        scopeKey: scope,
        title: "Outdated: Use fs.readFileSync everywhere",
        origin: "inferred",
        confidence: 0.3,
        body: "Always use synchronous fs.readFileSync for all file operations.",
        tags: ["filesystem"],
      });
      await knowledge.upsertKnowledge({
        scopeKey: scope,
        title: "Prefer async fs.promises for non-blocking IO",
        origin: "verified",
        sourceUrl: "https://example.com/async-io",
        confidence: 0.9,
        body: "Use fs.promises.readFile to avoid blocking the Electron main process.",
        tags: ["filesystem"],
      });

      const hits = knowledge.recallHybrid([scope], "file reading approach electron main process", 5);
      const titles = hits.map((h) => h.title);
      expect(titles).toContain("Prefer async fs.promises for non-blocking IO");
      // Outdated low-confidence entry should not rank above verified guidance
      const outdatedIdx = titles.indexOf("Outdated: Use fs.readFileSync everywhere");
      const verifiedIdx = titles.indexOf("Prefer async fs.promises for non-blocking IO");
      if (outdatedIdx >= 0 && verifiedIdx >= 0) {
        expect(verifiedIdx).toBeLessThan(outdatedIdx);
      }
    } finally {
      await closeStorage(opened);
    }
  });

  it("measures precision and recall on a controlled fixture", async () => {
    const { opened, knowledge } = await makeKnowledge();
    try {
      const scope = makeScope();
      const relevant = [
        { title: "React useEffect cleanup", body: "Always return a cleanup function from useEffect to prevent memory leaks.", tags: ["react"] },
        { title: "React state batching", body: "React 18 batches state updates automatically inside event handlers.", tags: ["react"] },
        { title: "React key prop", body: "Use stable unique keys for list items to enable efficient reconciliation.", tags: ["react"] },
      ];
      const irrelevant = [
        { title: "PostgreSQL vacuum", body: "Run VACUUM ANALYZE periodically to update query planner statistics.", tags: ["postgres"] },
        { title: "Docker layer caching", body: "Order Dockerfile instructions from least to most frequently changing.", tags: ["docker"] },
      ];
      for (const e of relevant) {
        await knowledge.upsertKnowledge({ scopeKey: scope, origin: "inferred", confidence: 0.8, ...e });
      }
      for (const e of irrelevant) {
        await knowledge.upsertKnowledge({ scopeKey: scope, origin: "inferred", confidence: 0.8, ...e });
      }

      const query = "react component lifecycle state update";
      const hits = knowledge.recallHybrid([scope], query, 10);
      const hitTitles = new Set(hits.map((h) => h.title));

      const relevantRetrieved = relevant.filter((e) => hitTitles.has(e.title)).length;
      const irrelevantRetrieved = irrelevant.filter((e) => hitTitles.has(e.title)).length;

      // Precision: relevant / total retrieved
      const precision = hits.length > 0 ? relevantRetrieved / hits.length : 1;
      // Recall: relevant retrieved / total relevant
      const recall = relevantRetrieved / relevant.length;

      expect(recall).toBeGreaterThanOrEqual(0.6);
      expect(precision).toBeGreaterThanOrEqual(0.5);
      expect(irrelevantRetrieved).toBe(0);
    } finally {
      await closeStorage(opened);
    }
  });
});

describe("Phase 2 §5.1 — Scope isolation, cache invalidation, concurrency, and fallback correctness", () => {
  async function openScopedBrain(): Promise<{
    opened: OpenStorageResult;
    bundle: ReturnType<typeof createBrainStorageFromDriver>;
    knowledge: KnowledgeService;
  }> {
    const dir = makeTempDir("app-know-sec4-");
    const opened = await openStorage({ filePath: join(dir, "brain.sqlite"), appVersion: "test" });
    const bundle = createBrainStorageFromDriver(opened.driver);
    return { opened, bundle, knowledge: new KnowledgeService(bundle.knowledge) };
  }

  it("enforces project and thread scope isolation while preserving shared user memory", async () => {
    const { opened, knowledge } = await openScopedBrain();
    try {
      const ws = normalizeWorkspaceScope(makeTempDir("ws-proj-"));
      await knowledge.upsertKnowledge({
        scopeKey: "user",
        title: "Shared formatting convention",
        origin: "verified",
        sourceUrl: "https://example.com/fmt",
        body: "Use strict TypeScript types across all packages and project threads.",
        tags: ["typescript"],
      });
      await knowledge.upsertKnowledge({
        scopeKey: "project:alpha",
        title: "Alpha billing invoice key",
        origin: "inferred",
        body: "Project alpha uses invoiceLedgerAlphaV2 for billing reconciliation.",
        tags: ["billing"],
      });
      await knowledge.upsertKnowledge({
        scopeKey: "thread:t-1",
        title: "Thread T1 local finding",
        origin: "inferred",
        body: "Thread one discovered race condition in threadOneMutexGuard.",
        tags: ["mutex"],
      });
      await knowledge.upsertKnowledge({
        scopeKey: "thread:t-2",
        title: "Thread T2 private finding",
        origin: "inferred",
        body: "Thread two holds confidential token threadTwoSecretMarker.",
        tags: ["secret"],
      });

      const hitsT1 = knowledge.recallHybrid(["user", ws, "project:alpha", "thread:t-1"], "invoiceLedgerAlphaV2 threadOneMutexGuard threadTwoSecretMarker typescript", 10);
      const titlesT1 = hitsT1.map((h) => h.title);
      expect(titlesT1).toContain("Shared formatting convention");
      expect(titlesT1).toContain("Alpha billing invoice key");
      expect(titlesT1).toContain("Thread T1 local finding");
      expect(titlesT1).not.toContain("Thread T2 private finding");
    } finally {
      await closeStorage(opened);
    }
  });

  it("handles empty datasets and large (>1200 node) datasets accurately", async () => {
    const { opened, knowledge } = await openScopedBrain();
    try {
      const scope = normalizeWorkspaceScope(makeTempDir("ws-scale-"));
      expect(knowledge.recallHybrid([scope], "anything at all", 6)).toEqual([]);
      expect(knowledge.recallHybrid([scope], "   ", 6)).toEqual([]);

      // Seed 1,250 distractors + 1 exact rare target
      for (let i = 0; i < 1250; i += 1) {
        await knowledge.upsertKnowledge({
          scopeKey: scope,
          slug: `noise-${i}`,
          title: `Routine maintenance note ${i}`,
          origin: "inferred",
          body: `Background telemetry entry ${i} about session metrics and authentication cache warmup.`,
          tags: ["telemetry"],
        });
      }
      await knowledge.upsertKnowledge({
        scopeKey: scope,
        slug: "rare-needle",
        title: "Needle: quantumZx91Anchor",
        origin: "verified",
        sourceUrl: "https://example.com/needle",
        body: "Rare symbol quantumZx91Anchor resolves the multi-tenant deadlock during shutdown.",
        tags: ["deadlock", "anchor"],
      });

      const hits = knowledge.recallHybrid([scope], "quantumZx91Anchor", 5);
      expect(hits.length).toBeGreaterThan(0);
      expect(hits[0]!.title).toBe("Needle: quantumZx91Anchor");
    } finally {
      await closeStorage(opened);
    }
  }, 60000);

  it("invalidates parsed vectors, tokenized sets, and FTS5 rows when a node is updated", async () => {
    const { opened, knowledge } = await openScopedBrain();
    try {
      const scope = normalizeWorkspaceScope(makeTempDir("ws-stale-"));
      await knowledge.upsertKnowledge({
        scopeKey: scope,
        slug: "mutable-rule",
        title: "Deprecated Zeta Rule",
        origin: "inferred",
        body: "Always route frames through legacyZetaKx91.",
        tags: ["zeta"],
      });

      // Prime all caches on the old content
      const before = knowledge.recallHybrid([scope], "legacyZetaKx91", 5);
      expect(before.map((h) => h.title)).toContain("Deprecated Zeta Rule");

      // Update the same slug with completely different content and title
      await knowledge.upsertKnowledge({
        scopeKey: scope,
        slug: "mutable-rule",
        title: "Modern Sigma Rule",
        origin: "verified",
        sourceUrl: "https://example.com/sigma-v2",
        body: "Use typedProxyChannelBeta across worker threads.",
        tags: ["sigma"],
      });

      const staleSearch = knowledge.recallHybrid([scope], "legacyZetaKx91", 5);
      expect(staleSearch).toEqual([]);

      const updatedSearch = knowledge.recallHybrid([scope], "typedProxyChannelBeta", 5);
      expect(updatedSearch.length).toBe(1);
      expect(updatedSearch[0]!.snippet).toContain("typedProxyChannelBeta");
    } finally {
      await closeStorage(opened);
    }
  });

  it("handles concurrent reads and writes safely without scope corruption", async () => {
    const { opened, knowledge } = await openScopedBrain();
    try {
      const scopeA = normalizeWorkspaceScope(makeTempDir("ws-conc-a-"));
      const scopeB = normalizeWorkspaceScope(makeTempDir("ws-conc-b-"));

      await Promise.all([
        knowledge.upsertKnowledge({
          scopeKey: scopeA,
          title: "Alpha concurrent guard",
          origin: "inferred",
          body: "Alpha uses concAlphaSymbol for lock safety.",
          tags: ["alpha"],
        }),
        knowledge.upsertKnowledge({
          scopeKey: scopeB,
          title: "Beta concurrent guard",
          origin: "inferred",
          body: "Beta uses concBetaSymbol for lock safety.",
          tags: ["beta"],
        }),
      ]);

      const queries = Array.from({ length: 20 }, (_, i) =>
        Promise.resolve().then(() =>
          i % 2 === 0
            ? knowledge.recallHybrid([scopeA], "concAlphaSymbol concBetaSymbol", 5)
            : knowledge.recallHybrid([scopeB], "concAlphaSymbol concBetaSymbol", 5),
        ),
      );
      const results = await Promise.all(queries);
      for (let i = 0; i < results.length; i += 1) {
        const expectedTitle = i % 2 === 0 ? "Alpha concurrent guard" : "Beta concurrent guard";
        const forbiddenTitle = i % 2 === 0 ? "Beta concurrent guard" : "Alpha concurrent guard";
        const titles = results[i]!.map((h) => h.title);
        expect(titles).toContain(expectedTitle);
        expect(titles).not.toContain(forbiddenTitle);
      }
    } finally {
      await closeStorage(opened);
    }
  });

  it("invalidates embedding cache on content, model identity, and disabled fallback", () => {
    clearEmbeddingCache();
    try {
      const v1 = computeTextEmbedding("hello   world\nembedding", { modelId: "model-a" });
      const stats1 = getEmbeddingCacheStats();
      expect(stats1.misses).toBe(1);
      expect(stats1.hits).toBe(0);

      // Whitespace-normalized equivalent text under same model hits cache
      const v1Hit = computeTextEmbedding("hello world embedding", { modelId: "model-a" });
      expect(v1Hit).toEqual(v1);
      expect(getEmbeddingCacheStats().hits).toBe(1);

      // Different model identity misses cache even for identical input text
      const v2 = computeTextEmbedding("hello world embedding", { modelId: "model-b" });
      expect(v2).toEqual(v1);
      expect(getEmbeddingCacheStats().misses).toBe(2);

      // Content change misses cache
      computeTextEmbedding("completely different content", { modelId: "model-a" });
      expect(getEmbeddingCacheStats().misses).toBe(3);

      // Disabled fallback works deterministically without retaining entries
      process.env.NINSOR_EMBEDDING_CACHE_DISABLED = "1";
      clearEmbeddingCache();
      const vNoCache = computeTextEmbedding("disabled cache deterministic check");
      expect(vNoCache).toHaveLength(384);
      expect(getEmbeddingCacheStats().disabled).toBe(true);
      expect(getEmbeddingCacheStats().size).toBe(0);
    } finally {
      delete process.env.NINSOR_EMBEDDING_CACHE_DISABLED;
      clearEmbeddingCache();
    }
  });

  it("produces identical recall results between the FTS5 index path and the LIKE fallback path", async () => {
    const { opened, knowledge } = await openScopedBrain();
    try {
      const wsA = normalizeWorkspaceScope(makeTempDir("ws-equiv-a-"));
      const wsB = normalizeWorkspaceScope(makeTempDir("ws-equiv-b-"));

      await knowledge.upsertKnowledge({
        scopeKey: "user",
        slug: "sqlite-wal-global",
        title: "SQLite WAL Global Rule",
        origin: "verified",
        sourceUrl: "https://sqlite.org/wal.html",
        confidence: 0.95,
        body: "Enable WAL mode for concurrent read transactions and refer to [[connection-pooling]].",
        tags: ["sqlite", "wal"],
      });
      await knowledge.upsertKnowledge({
        scopeKey: wsA,
        slug: "connection-pooling",
        title: "SQLite Connection Pooling",
        origin: "verified",
        sourceUrl: "https://example.com/pool",
        confidence: 0.9,
        body: "Use serialized write transactions and bounded SQLite connection pooling.",
        tags: ["sqlite"],
      });
      await knowledge.upsertKnowledge({
        scopeKey: wsA,
        slug: "react-render",
        title: "React Memoization Guide",
        origin: "inferred",
        confidence: 0.75,
        body: "Avoid recreating callbacks inside heavy React tables.",
        tags: ["react"],
      });
      await knowledge.upsertKnowledge({
        scopeKey: wsB,
        slug: "sqlite-beta",
        title: "Beta Workspace SQLite Note",
        origin: "inferred",
        confidence: 0.8,
        body: "Beta workspace connection pooling configuration.",
        tags: ["sqlite"],
      });

      const indexedHits = knowledge.recallHybrid(["user", wsA], "sqlite connection pooling", 5);
      expect(indexedHits.length).toBeGreaterThanOrEqual(2);

      // Drop FTS5 virtual table and use a fresh service instance to exercise the SQL LIKE fallback
      opened.driver.database.exec("DROP TRIGGER IF EXISTS knowledge_nodes_fts_ad; DROP TABLE IF EXISTS knowledge_nodes_fts;");
      const fallbackBundle = createBrainStorageFromDriver(opened.driver);
      const fallbackKnowledge = new KnowledgeService(fallbackBundle.knowledge);
      const fallbackHits = fallbackKnowledge.recallHybrid(["user", wsA], "sqlite connection pooling", 5);

      expect(fallbackHits).toEqual(indexedHits);
    } finally {
      await closeStorage(opened);
    }
  });
});

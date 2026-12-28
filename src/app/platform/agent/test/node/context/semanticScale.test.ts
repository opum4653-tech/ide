/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { closeStorage, openStorage, type CodebaseChunkInput, type OpenStorageResult } from "@app/storage";
import { afterEach, describe, expect, it } from "vitest";
import { createBrainStorageFromDriver } from "../../../node/brain/runtimeStore";
import { resolveCanonicalRootIdentity } from "../../../node/search/rootIdentity";
import { resetUnifiedSearchEngineForTests } from "../../../node/search/searchEngine";
import {
  createWorkspaceTsContext,
  getTsProgramCacheStats,
  resetTsProgramsCache,
  setMaxTsProgramsForTest,
} from "../../../node/tools/ast/symbols/program";
import { querySemanticCodeChunks } from "../../../node/context/chunkIndex";
import { computeTextEmbedding, getActiveEmbeddingProfile } from "../../../node/context/codebaseEmbeddings";
import { CodebaseIndexer } from "../../../node/context/codebaseIndexer";

const tempDirs: string[] = [];
const openedStores: OpenStorageResult[] = [];

function makeTempDir(prefix = "app-p1c-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function openTempStorage(): Promise<OpenStorageResult> {
  const dir = makeTempDir("app-p1c-db-");
  const opened = await openStorage({ filePath: join(dir, "brain.sqlite"), appVersion: "test" });
  openedStores.push(opened);
  return opened;
}

function makeSparseVec(dims: number, activeIdx: number, secondaryIdx = 0): number[] {
  const vec = new Array<number>(dims).fill(0);
  vec[activeIdx % dims] = 0.9;
  vec[secondaryIdx % dims] = (vec[secondaryIdx % dims] ?? 0) + 0.1;
  return vec;
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx] ?? 0;
}

afterEach(async () => {
  resetTsProgramsCache();
  resetUnifiedSearchEngineForTests();
  while (openedStores.length > 0) {
    const s = openedStores.pop();
    if (s) await closeStorage(s).catch(() => undefined);
  }
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d) rmSync(d, { recursive: true, force: true });
  }
});

describe("Phase 1C Stop Gate — Separated Semantic Retrieval, Model Invalidation, TS Partitioning & SQLite RepoMap", () => {
  it("eliminates LIMIT 1500 recency starvation via Small Exact and Fair-Partitioned Bounded Partial modes + cursors", async () => {
    const opened = await openTempStorage();
    const { codebase } = createBrainStorageFromDriver(opened.driver);
    const rootKey = "root:semantic-modes";
    const profile = getActiveEmbeddingProfile();
    const dims = profile.dims;

    // Seed 1,650 chunks (> old 1,500 cutoff): put target chunk in older a_core/mod.ts (inserted first, older updated_at)
    const targetVec = makeSparseVec(dims, 17, 19);
    const items = [];
    items.push({
      rootKey,
      relPath: "a_core/mod.ts",
      mtimeMs: 1000,
      sizeBytes: 120,
      sha256: "sha-target",
      language: "typescript",
      symbols: [{ name: "ledgerSettlementCore", kind: "function", line: 1 }],
      chunks: [
        {
          chunkId: "target-old-core",
          startLine: 1,
          endLine: 10,
          symbolName: "ledgerSettlementCore",
          content: "export function ledgerSettlementCore() { return 'ok'; }",
          vector: targetVec,
          embeddingModelId: profile.modelId,
          embeddingModelRevision: profile.modelRevision,
          embeddingDims: dims,
          preprocessingFingerprint: profile.preprocessingFingerprint,
          chunkingVersion: profile.chunkingVersion,
        } satisfies CodebaseChunkInput,
      ],
      edges: [],
    });

    for (let i = 0; i < 1649; i += 1) {
      const bucket = i < 800 ? "m_services" : "z_tests";
      const rel = `${bucket}/item_${String(i).padStart(4, "0")}.ts`;
      const noiseVec = makeSparseVec(dims, (i % 300) + 25, (i % 200) + 26);
      items.push({
        rootKey,
        relPath: rel,
        mtimeMs: 2000 + i,
        sizeBytes: 100,
        sha256: `sha-${i}`,
        language: "typescript",
        symbols: [],
        chunks: [
          {
            chunkId: `chunk-${i}`,
            startLine: 1,
            endLine: 5,
            symbolName: `fn_${i}`,
            content: `export const val_${i} = ${i};`,
            vector: noiseVec,
            embeddingModelId: profile.modelId,
            embeddingModelRevision: profile.modelRevision,
            embeddingDims: dims,
            preprocessingFingerprint: profile.preprocessingFingerprint,
            chunkingVersion: profile.chunkingVersion,
          } satisfies CodebaseChunkInput,
        ],
        edges: [],
      });
    }
    await codebase.replaceFileIndexBatch(items);

    // 1. Small Exact Mode (1,650 <= 5,000): examines 100% of compatible chunks & finds old a_core/mod.ts
    const exactRes = codebase.searchHybridDetailed({
      rootKeys: [rootKey],
      query: "unrelated conceptually",
      queryVector: targetVec,
      expectedProfile: profile,
      smallExactThreshold: 5_000,
      limit: 5,
    });
    expect(exactRes.coverage.mode).toBe("exact_small");
    expect(exactRes.coverage.approximate).toBe(false);
    expect(exactRes.coverage.semanticPartial).toBe(false);
    expect(exactRes.coverage.examinedCandidates).toBe(1650);
    expect(exactRes.coverage.examinedRatio).toBe(1);
    expect(exactRes.hits.some((h) => h.chunkId === "target-old-core")).toBe(true);

    // 2. Fair-Partitioned Bounded Partial Mode when corpus exceeds threshold (threshold=400, budget=500)
    const partialRes = codebase.searchHybridDetailed({
      rootKeys: [rootKey],
      query: "ledgerSettlementCore",
      queryVector: targetVec,
      expectedProfile: profile,
      smallExactThreshold: 400,
      perQueryBudget: 500,
      limit: 5,
    });
    expect(partialRes.coverage.mode).toBe("bounded_partial");
    expect(partialRes.coverage.approximate).toBe(true);
    expect(partialRes.coverage.semanticPartial).toBe(true);
    expect(partialRes.coverage.examinedCandidates).toBeLessThanOrEqual(500);
    expect(partialRes.coverage.continuationCursor).not.toBeNull();
    expect(partialRes.coverage.retrievalBudgetExhausted).toBe(true);
    // Old a_core target STILL found despite newer z_tests!
    expect(partialRes.hits.some((h) => h.chunkId === "target-old-core")).toBe(true);

    // 3. Keyset continuation advances cleanly
    const page2 = codebase.searchHybridDetailed({
      rootKeys: [rootKey],
      query: "val",
      queryVector: targetVec,
      expectedProfile: profile,
      smallExactThreshold: 400,
      perQueryBudget: 400,
      continuationCursor: partialRes.coverage.continuationCursor,
      limit: 5,
    });
    expect(page2.coverage.mode).toBe("bounded_partial");
    expect(page2.coverage.examinedCandidates).toBeGreaterThan(0);
  });

  it("rejects mismatched model/dims vectors cleanly and invalidates + re-embeds affected files without resetting search state", async () => {
    const opened = await openTempStorage();
    const { codebase, discovery } = createBrainStorageFromDriver(opened.driver);
    const repo = makeTempDir("app-p1c-compat-");
    mkdirSync(join(repo, "src"), { recursive: true });
    writeFileSync(join(repo, "src", "service.ts"), "export function processPaymentSettlement() { return true; }\n");
    writeFileSync(join(repo, "src", "legacy.ts"), "export function legacyBillingCompute() { return false; }\n");

    const indexer = new CodebaseIndexer(() => codebase, () => discovery);
    await indexer.indexWorkspaceRoot(repo);
    const rootKey = resolveCanonicalRootIdentity(repo).rootKey;

    // Tamper legacy.ts chunk row to simulate an older 768-dim model
    opened.driver.database
      .prepare(
        `UPDATE codebase_chunks
         SET embedding_dims = 768, embedding_model_id = 'old-embed-v0', vector_json = ?
         WHERE root_key = ? AND rel_path = 'src/legacy.ts'`,
      )
      .run(JSON.stringify(makeSparseVec(768, 5)), rootKey);

    const profile = getActiveEmbeddingProfile();
    const queryVec = computeTextEmbedding("legacyBillingCompute", { modelId: profile.modelId });

    // Compatibility gate skips incompatible vectors immediately during search
    const beforeInv = codebase.searchHybridDetailed({
      rootKeys: [rootKey],
      query: "conceptOnlyMissingLexical",
      queryVector: queryVec,
      expectedProfile: profile,
    });
    expect(beforeInv.coverage.incompatibleSkippedCount).toBeGreaterThanOrEqual(1);
    expect(beforeInv.hits.some((h) => h.relPath === "src/legacy.ts")).toBe(false);

    // Run invalidation -> marks chunks incompatible & codebase_file_states.semantic_state='incompatible' while search_state stays 'indexed'
    const invRes = await codebase.invalidateIncompatibleEmbeddings(rootKey, profile);
    expect(invRes.markedChunks).toBeGreaterThanOrEqual(1);
    expect(invRes.affectedFiles).toBe(1);

    const stateRow = opened.driver.database
      .prepare("SELECT discovery_state, search_state, semantic_state FROM codebase_file_states WHERE root_key = ? AND rel_path = 'src/legacy.ts'")
      .get(rootKey) as { discovery_state: string; search_state: string; semantic_state: string };
    expect(stateRow.discovery_state).toBe("discovered");
    expect(stateRow.search_state).toBe("indexed");
    expect(stateRow.semantic_state).toBe("incompatible");

    // Incremental re-index re-embeds ONLY incompatible legacy.ts back to 'embedded'
    const reRun = await indexer.indexWorkspaceRoot(repo, { force: false });
    expect(reRun.indexed).toBe(1);

    const afterState = opened.driver.database
      .prepare("SELECT semantic_state FROM codebase_file_states WHERE root_key = ? AND rel_path = 'src/legacy.ts'")
      .get(rootKey) as { semantic_state: string };
    expect(afterState.semantic_state).toBe("embedded");

    const afterInv = codebase.searchHybridDetailed({
      rootKeys: [rootKey],
      query: "legacyBillingCompute",
      queryVector: queryVec,
      expectedProfile: profile,
    });
    expect(afterInv.coverage.incompatibleSkippedCount).toBe(0);
    expect(afterInv.hits.some((h) => h.relPath === "src/legacy.ts")).toBe(true);
  });

  it("partitions TypeScript AST per tsconfig/project-reference and evicts LRU programs cleanly", () => {
    const mono = makeTempDir("app-p1c-tsmono-");
    mkdirSync(join(mono, "packages", "pkgA"), { recursive: true });
    mkdirSync(join(mono, "packages", "pkgB"), { recursive: true });
    mkdirSync(join(mono, "packages", "pkgC"), { recursive: true });

    writeFileSync(
      join(mono, "tsconfig.json"),
      JSON.stringify({
        files: [],
        references: [
          { path: "./packages/pkgA" },
          { path: "./packages/pkgB" },
          { path: "./packages/pkgC" },
        ],
      }),
    );
    for (const pkg of ["pkgA", "pkgB", "pkgC"]) {
      writeFileSync(
        join(mono, "packages", pkg, "tsconfig.json"),
        JSON.stringify({ compilerOptions: { composite: true, noEmit: true }, include: ["*.ts"] }),
      );
      writeFileSync(join(mono, "packages", pkg, "mod.ts"), `export const ${pkg}Value = 1;\n`);
    }

    setMaxTsProgramsForTest(2);
    const ctxA = createWorkspaceTsContext(mono, join(mono, "packages", "pkgA", "mod.ts"));
    const ctxB = createWorkspaceTsContext(mono, join(mono, "packages", "pkgB", "mod.ts"));
    expect(resolve(ctxA.configPath ?? "")).toBe(resolve(join(mono, "packages", "pkgA", "tsconfig.json")));
    expect(resolve(ctxB.configPath ?? "")).toBe(resolve(join(mono, "packages", "pkgB", "tsconfig.json")));
    expect(ctxA.partitionedByConfig).toBe(true);
    expect(ctxA.scopeLimited).toBe(false);

    // Loading 3rd partition evicts oldest (pkgA) down to maxPrograms = 2
    const ctxC = createWorkspaceTsContext(mono, join(mono, "packages", "pkgC", "mod.ts"));
    expect(resolve(ctxC.configPath ?? "")).toBe(resolve(join(mono, "packages", "pkgC", "tsconfig.json")));

    const stats = getTsProgramCacheStats();
    expect(stats.activePrograms).toBe(2);
    expect(stats.evictedPrograms).toBe(1);
    expect(stats.cachedConfigKeys).not.toContain(resolve(join(mono, "packages", "pkgA", "tsconfig.json")));
  });

  it("removes the 500-file walk cutoff in chunkIndex.ts fallback using UnifiedSearchEngine streaming", async () => {
    const root = makeTempDir("app-p1c-chunk600-");
    mkdirSync(join(root, "src", "z_tail"), { recursive: true });
    for (let i = 0; i < 600; i += 1) {
      const sub = i < 580 ? `src/mod_${String(i).padStart(4, "0")}.ts` : `src/z_tail/file_${i}.ts`;
      const content =
        i === 590
          ? "export function distributedConsensusFailoverLedger() { return 'quorum-ready'; }\n"
          : `export const spacerModule${i} = ${i};\n`;
      writeFileSync(join(root, sub), content);
    }

    const chunks = await querySemanticCodeChunks(root, "distributedConsensusFailoverLedger", 5);
    expect(chunks.some((c) => c.file === "src/z_tail/file_590.ts")).toBe(true);
  }, 20_000);

  it("builds ranked RepoMap and multi-hop architecture graph slice directly from SQLite aggregations", async () => {
    const opened = await openTempStorage();
    const { codebase, discovery } = createBrainStorageFromDriver(opened.driver);
    const repo = makeTempDir("app-p1c-repomap-");
    mkdirSync(join(repo, "src"), { recursive: true });

    writeFileSync(
      join(repo, "src", "coreAuth.ts"),
      `export function verifySession() { return true; }\nexport function signToken() { return "tok"; }\n`,
    );
    writeFileSync(
      join(repo, "src", "apiUsers.ts"),
      `import { verifySession } from "./coreAuth";\nexport function handleUsers(app: any) { app.get("/api/users", () => verifySession()); return "SELECT * FROM user_profiles"; }\n`,
    );
    writeFileSync(
      join(repo, "src", "apiBilling.ts"),
      `import { verifySession } from "./coreAuth";\nexport function handleBilling() { return verifySession(); }\n`,
    );

    const indexer = new CodebaseIndexer(() => codebase, () => discovery);
    await indexer.indexWorkspaceRoot(repo);

    const repoMap = indexer.buildRankedRepoMap(repo, 10);
    expect(repoMap).not.toBeNull();
    expect(repoMap?.files.length).toBe(3);
    // coreAuth.ts is imported/called by both apiUsers.ts and apiBilling.ts -> highest rank!
    expect(repoMap?.files[0]?.file).toBe("src/coreAuth.ts");

    const graph = indexer.exportArchitectureGraphSlice(repo, { seedFiles: ["src/apiUsers.ts"], maxHops: 2 });
    expect(graph.nodes.some((n) => n.id === "src/apiUsers.ts")).toBe(true);
    expect(graph.edges.some((e) => e.edgeKind === "import" && e.to === "./coreAuth")).toBe(true);
  });

  it("establishes pre-ANN semantic baseline metrics across 2K Exact and 10K Bounded Partial chunks", async () => {
    const opened = await openTempStorage();
    const { codebase } = createBrainStorageFromDriver(opened.driver);
    const rootKey = "root:pre-ann-baseline";
    const profile = getActiveEmbeddingProfile();
    const dims = profile.dims;

    const targetVec = makeSparseVec(dims, 11, 29);
    const seedBatch = [];
    for (let i = 0; i < 2_000; i += 1) {
      const vec = i === 123 ? targetVec : makeSparseVec(dims, (i % 340) + 40, (i % 300) + 41);
      seedBatch.push({
        rootKey,
        relPath: `pkg_${i % 10}/mod_${String(i).padStart(5, "0")}.ts`,
        mtimeMs: 1000 + i,
        sizeBytes: 90,
        sha256: `sha-b-${i}`,
        language: "typescript",
        symbols: [],
        chunks: [
          {
            chunkId: `b-${i}`,
            startLine: 1,
            endLine: 4,
            symbolName: `fn_${i}`,
            content: `export function fn_${i}() { return ${i}; }`,
            vector: vec,
            embeddingModelId: profile.modelId,
            embeddingModelRevision: profile.modelRevision,
            embeddingDims: dims,
            preprocessingFingerprint: profile.preprocessingFingerprint,
            chunkingVersion: profile.chunkingVersion,
          } satisfies CodebaseChunkInput,
        ],
        edges: [],
      });
    }
    await codebase.replaceFileIndexBatch(seedBatch);

    // 2K Small Exact baseline (cold + warm)
    codebase.__clearParsedVectorCacheForTest();
    const tCold2k = performance.now();
    const res2kCold = codebase.searchHybridDetailed({
      rootKeys: [rootKey],
      query: "fn_123",
      queryVector: targetVec,
      expectedProfile: profile,
      smallExactThreshold: 5_000,
    });
    const cold2kMs = performance.now() - tCold2k;

    const warm2kSamples: number[] = [];
    for (let i = 0; i < 15; i += 1) {
      const t0 = performance.now();
      codebase.searchHybridDetailed({
        rootKeys: [rootKey],
        query: "fn_123",
        queryVector: targetVec,
        expectedProfile: profile,
        smallExactThreshold: 5_000,
      });
      warm2kSamples.push(performance.now() - t0);
    }
    warm2kSamples.sort((a, b) => a - b);

    // Grow corpus to 10K chunks for Fair-Partitioned Bounded Partial baseline
    const extraBatch = [];
    for (let i = 2_000; i < 10_000; i += 1) {
      extraBatch.push({
        rootKey,
        relPath: `pkg_${i % 10}/mod_${String(i).padStart(5, "0")}.ts`,
        mtimeMs: 1000 + i,
        sizeBytes: 90,
        sha256: `sha-b-${i}`,
        language: "typescript",
        symbols: [],
        chunks: [
          {
            chunkId: `b-${i}`,
            startLine: 1,
            endLine: 4,
            symbolName: `fn_${i}`,
            content: `export function fn_${i}() { return ${i}; }`,
            vector: makeSparseVec(dims, (i % 340) + 40, (i % 300) + 41),
            embeddingModelId: profile.modelId,
            embeddingModelRevision: profile.modelRevision,
            embeddingDims: dims,
            preprocessingFingerprint: profile.preprocessingFingerprint,
            chunkingVersion: profile.chunkingVersion,
          } satisfies CodebaseChunkInput,
        ],
        edges: [],
      });
    }
    for (let off = 0; off < extraBatch.length; off += 2000) {
      await codebase.replaceFileIndexBatch(extraBatch.slice(off, off + 2000));
    }

    codebase.__clearParsedVectorCacheForTest();
    const tCold10k = performance.now();
    const res10kCold = codebase.searchHybridDetailed({
      rootKeys: [rootKey],
      query: "fn_123",
      queryVector: targetVec,
      expectedProfile: profile,
      smallExactThreshold: 5_000,
      perQueryBudget: 2_400,
    });
    const cold10kMs = performance.now() - tCold10k;

    const warm10kSamples: number[] = [];
    for (let i = 0; i < 15; i += 1) {
      const t0 = performance.now();
      codebase.searchHybridDetailed({
        rootKeys: [rootKey],
        query: "fn_123",
        queryVector: targetVec,
        expectedProfile: profile,
        smallExactThreshold: 5_000,
        perQueryBudget: 2_400,
      });
      warm10kSamples.push(performance.now() - t0);
    }
    warm10kSamples.sort((a, b) => a - b);

    console.log(
      `[Phase 1C Pre-ANN Baseline] 2K(Exact): examined=${res2kCold.coverage.examinedCandidates} coldMs=${cold2kMs.toFixed(1)} warmP50=${percentile(warm2kSamples, 50).toFixed(2)}ms p95=${percentile(warm2kSamples, 95).toFixed(2)}ms found=${res2kCold.hits.some((h) => h.chunkId === "b-123")} | 10K(BoundedPartial): examined=${res10kCold.coverage.examinedCandidates}/${res10kCold.coverage.eligibleCandidateEstimate} ratio=${res10kCold.coverage.examinedRatio} coldMs=${cold10kMs.toFixed(1)} warmP50=${percentile(warm10kSamples, 50).toFixed(2)}ms p95=${percentile(warm10kSamples, 95).toFixed(2)}ms found=${res10kCold.hits.some((h) => h.chunkId === "b-123")}`,
    );

    expect(res2kCold.hits.some((h) => h.chunkId === "b-123")).toBe(true);
    expect(res10kCold.coverage.mode).toBe("bounded_partial");
    expect(res10kCold.hits.some((h) => h.chunkId === "b-123")).toBe(true);
  }, 60_000);
});

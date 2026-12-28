/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeStorage, openStorage, type OpenStorageResult } from "@app/storage";
import { afterEach, describe, expect, it } from "vitest";
import { BinaryBloomFilter } from "../../../node/search/bloomFilter";
import {
  acquireReaderPin,
  atomicWriteWithFsync,
  collectGarbageGenerations,
  generationDirPath,
  readCompactManifest,
  releaseReaderPin,
  stageSqliteGeneration,
} from "../../../node/search/generationStore";
import {
  ByteBoundedLru,
  FOREGROUND_QUERY_RESERVE_BYTES,
  SEARCH_BRAIN_GLOBAL_CACHE_BYTES,
  searchMemoryCoordinator,
} from "../../../node/search/memoryBudget";
import { RepositoryPathIndex } from "../../../node/search/pathIndex";
import { clearRootIdentityCacheForTests, resolveCanonicalRootIdentity } from "../../../node/search/rootIdentity";
import { ShardedTrigramIndex } from "../../../node/search/trigramIndex";

const tempDirs: string[] = [];
const openedStores: OpenStorageResult[] = [];

function makeTempDir(prefix = "app-idx-storage-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function openTempStorage(): Promise<OpenStorageResult> {
  const dir = makeTempDir("app-idx-db-");
  const opened = await openStorage({ filePath: join(dir, "brain.sqlite"), appVersion: "test" });
  openedStores.push(opened);
  return opened;
}

afterEach(async () => {
  searchMemoryCoordinator.resetGlobalBudgetForTest();
  clearRootIdentityCacheForTests();
  while (openedStores.length > 0) {
    const s = openedStores.pop();
    if (s) await closeStorage(s).catch(() => undefined);
  }
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d) rmSync(d, { recursive: true, force: true });
  }
});

describe("Phase 1B Byte-Bounded Disk Indexes, Bloom Filters & Cross-Store Crash Recovery", () => {
  it("enforces global byte budget and eviction priority with foreground reserve headroom", () => {
    searchMemoryCoordinator.setGlobalBudgetForTest(2000 + FOREGROUND_QUERY_RESERVE_BYTES);
    const lowPriority = new ByteBoundedLru<string, string>("testLow", 4096, 1);
    const highPriority = new ByteBoundedLru<string, string>("testHigh", 4096, 5);
    const baseManaged = searchMemoryCoordinator.getTotalManagedBytes();

    try {
      lowPriority.set("k1", "a", 1200);
      lowPriority.set("k2", "b", 1200);
      highPriority.set("h1", "x", 1500);

      // Simulate pressure sampling with huge ceiling override below live bytes
      searchMemoryCoordinator.setGlobalBudgetForTest(baseManaged + FOREGROUND_QUERY_RESERVE_BYTES + 1600);
      const snap = searchMemoryCoordinator.samplePressure(0);

      expect(snap.level).toBe("critical");
      // Low-priority cache evicted first while high-priority retained cleanly
      expect(lowPriority.getCurrentBytes()).toBeLessThan(2400);
      expect(highPriority.get("h1")).toBe("x");
      expect(snap.recommendedIndexWorkers).toBe(0);
      expect(snap.recommendedReadBatchSize).toBe(16);
    } finally {
      lowPriority.dispose();
      highPriority.dispose();
      searchMemoryCoordinator.resetGlobalBudgetForTest();
    }
  });

  it("maintains strict negative-skip-only Bloom semantics with <2% FPR and zero false negatives on corruption", async () => {
    // 10,000 strings + 10,000 uint32 keys = 20,000 items @ 10 bits/item (~0.82% theoretical FPR)
    const bloom = new BinaryBloomFilter(20_000, 10, 7);
    for (let i = 0; i < 10_000; i += 1) {
      bloom.addString(`sym_${i}`);
      bloom.addUint32((0x616263 + i) >>> 0);
    }

    // Zero false negatives across all inserted keys
    for (let i = 0; i < 10_000; i += 1) {
      expect(bloom.mightContainString(`sym_${i}`)).toBe(true);
      expect(bloom.mightContainUint32((0x616263 + i) >>> 0)).toBe(true);
    }

    // Measure false positive rate across 5,000 non-inserted strings (< 2% threshold)
    let falsePositives = 0;
    for (let i = 20_000; i < 25_000; i += 1) {
      if (bloom.mightContainString(`absent_sym_${i}`)) falsePositives += 1;
    }
    const fpr = falsePositives / 5_000;
    expect(fpr).toBeLessThan(0.02);

    // Roundtrip CRC-32 validation rejects tampered payload
    const raw = bloom.serialize();
    expect(BinaryBloomFilter.deserialize(raw)).not.toBeNull();
    raw[raw.length - 1] ^= 0xff;
    expect(BinaryBloomFilter.deserialize(raw)).toBeNull();

    // Multi-shard search skips non-matching shard via Bloom and recovers seamlessly if .bloom is corrupt
    const root = makeTempDir("app-bloom-repo-");
    const cacheDir = makeTempDir("app-bloom-cache-");
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(root, "src", "first.ts"), "export const firstShardAlphaValue = 1;\n");
    writeFileSync(join(root, "src", "second.ts"), "export const secondShardBetaSentinel = 2;\n");

    const pathIndex = new RepositoryPathIndex(root, cacheDir);
    const trigram = new ShardedTrigramIndex(root, pathIndex, join(cacheDir, "trigrams"));
    await trigram.buildFullOrIncremental({ shardSize: 1 });

    // Search target in only one shard -> non-matching shard is Bloom-skipped
    const resClean = await trigram.search({ pattern: "secondShardBetaSentinel", literal: true });
    expect(resClean.usedLiveFallback).toBe(false);
    expect(resClean.bloomSkippedShards).toBeGreaterThanOrEqual(1);
    expect(resClean.matches.some((m) => m.file === "src/second.ts")).toBe(true);

    // Corrupt ALL .bloom files on disk and clear cache by reopening -> must NOT false-negative!
    const gen1Dir = join(cacheDir, "trigrams", "gen_1");
    for (const f of readdirSync(gen1Dir)) {
      if (f.endsWith(".bloom")) writeFileSync(join(gen1Dir, f), "TAMPERED_BLOOM");
    }

    const pathIndex2 = new RepositoryPathIndex(root, cacheDir);
    const trigram2 = new ShardedTrigramIndex(root, pathIndex2, join(cacheDir, "trigrams"));
    expect(await trigram2.loadFromDisk()).toBe(true);
    const resFallback = await trigram2.search({ pattern: "secondShardBetaSentinel", literal: true });
    expect(resFallback.bloomSkippedShards).toBe(0);
    expect(resFallback.matches.some((m) => m.file === "src/second.ts")).toBe(true);

    trigram.dispose();
    pathIndex.dispose();
    trigram2.dispose();
    pathIndex2.dispose();
  });

  it("handles cross-store crash recovery (pre-flip orphan & post-flip SQLite reconciliation) plus reader pins and GC", async () => {
    const opened = await openTempStorage();
    const root = makeTempDir("app-crash-repo-");
    const cacheDir = makeTempDir("app-crash-cache-");
    const trigramDir = join(cacheDir, "trigrams");
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(root, "src", "mod.ts"), "export function stableKernelEntry() { return 42; }\n");

    const pathIndex = new RepositoryPathIndex(root, cacheDir);
    const trigram = new ShardedTrigramIndex(root, pathIndex, trigramDir, { driver: opened.driver });
    await trigram.buildFullOrIncremental({ shardSize: 8 });

    // Compact O(1) root manifest validation
    const manifestPath = join(trigramDir, "manifest.json");
    const manifest = await readCompactManifest(manifestPath);
    expect(manifest).not.toBeNull();
    expect(manifest?.generation).toBe(1);
    expect(manifest?.catalogFile).toBe("shards.catalog.json");
    const manifestRaw = readFileSync(manifestPath, "utf8");
    expect(manifestRaw.includes("shards.catalog.json")).toBe(true);
    expect(manifestRaw.length).toBeLessThan(1024);

    // SQLite active generation check
    const genRow1 = opened.driver.database
      .prepare("SELECT status, generation FROM codebase_index_generations WHERE root_key = ? AND generation = 1")
      .get(resolveCanonicalRootIdentity(root).rootKey) as { status: string; generation: number };
    expect(genRow1.status).toBe("active");

    // Scenario A: Crash before manifest flip leaves orphaned gen_2 + .tmp. file + SQLite staged_verified
    const orphanGenDir = generationDirPath(trigramDir, 2);
    mkdirSync(orphanGenDir, { recursive: true });
    writeFileSync(join(trigramDir, ".manifest.json.tmp.crash"), "partial");
    await stageSqliteGeneration(opened.driver, resolveCanonicalRootIdentity(root).rootKey, 2, "staged_verified", "deadbeef", 1);

    const pathIndex2 = new RepositoryPathIndex(root, cacheDir);
    const trigram2 = new ShardedTrigramIndex(root, pathIndex2, trigramDir, { driver: opened.driver });
    expect(await trigram2.loadFromDisk()).toBe(true);
    expect(trigram2.getGeneration()).toBe(1);
    expect(existsSync(orphanGenDir)).toBe(false);
    expect(existsSync(join(trigramDir, ".manifest.json.tmp.crash"))).toBe(false);

    // Pin gen_1 while publishing incremental gen_2 -> gen_1 MUST be retained until pin released
    const identity = resolveCanonicalRootIdentity(root);
    const pin = await acquireReaderPin(trigramDir, identity.rootKey, 1, opened.driver, 30_000);
    writeFileSync(join(root, "src", "mod.ts"), "export function updatedKernelEntryV2() { return 99; }\n");
    writeFileSync(join(root, "src", "extra.ts"), "export const extraAddedToken = true;\n");
    pathIndex2.upsertLiveFile("src/mod.ts", 50, Date.now());
    pathIndex2.upsertLiveFile("src/extra.ts", 40, Date.now());
    trigram2.notifyFileChanged("src/mod.ts");
    trigram2.notifyFileChanged("src/extra.ts");

    await trigram2.buildFullOrIncremental({ shardSize: 8 });
    expect(trigram2.getGeneration()).toBe(2);
    expect(existsSync(generationDirPath(trigramDir, 1))).toBe(true); // Pinned gen_1 preserved!

    // Verify new generation finds v2 token cleanly and excludes superseded v1 text
    const searchV2 = await trigram2.search({ pattern: "updatedKernelEntryV2", literal: true });
    expect(searchV2.matches.some((m) => m.file === "src/mod.ts")).toBe(true);
    const searchStale = await trigram2.search({ pattern: "stableKernelEntry", literal: true });
    expect(searchStale.matches).toHaveLength(0);

    // Release pin and run GC -> gen_1 is now deleted
    await releaseReaderPin(pin, opened.driver);
    const gcAfterRelease = await collectGarbageGenerations({
      baseDir: trigramDir,
      rootKey: identity.rootKey,
      activeGeneration: 2,
      driver: opened.driver,
    });
    expect(gcAfterRelease.deletedGenerations).toContain(1);
    expect(existsSync(generationDirPath(trigramDir, 1))).toBe(false);

    // Scenario B: Simulate crash between Step 5 (manifest flip -> 2) and Step 6 (SQLite active still 1)
    opened.driver.database
      .prepare("UPDATE codebase_index_generations SET status = 'active' WHERE root_key = ? AND generation = 1")
      .run(identity.rootKey);
    opened.driver.database
      .prepare("UPDATE codebase_index_generations SET status = 'staged_verified' WHERE root_key = ? AND generation = 2")
      .run(identity.rootKey);

    const pathIndex3 = new RepositoryPathIndex(root, cacheDir);
    const trigram3 = new ShardedTrigramIndex(root, pathIndex3, trigramDir, { driver: opened.driver });
    expect(await trigram3.loadFromDisk()).toBe(true);

    const reconciled1 = opened.driver.database
      .prepare("SELECT status FROM codebase_index_generations WHERE root_key = ? AND generation = 1")
      .get(identity.rootKey) as { status: string };
    const reconciled2 = opened.driver.database
      .prepare("SELECT status FROM codebase_index_generations WHERE root_key = ? AND generation = 2")
      .get(identity.rootKey) as { status: string };
    expect(reconciled1.status).toBe("superseded");
    expect(reconciled2.status).toBe("active");

    trigram.dispose();
    pathIndex.dispose();
    trigram2.dispose();
    pathIndex2.dispose();
    trigram3.dispose();
    pathIndex3.dispose();
  });

  it("supports PathIndex v1->v2 migration, paginated search, and multi-metric backpressure telemetry", async () => {
    const root = makeTempDir("app-pathmig-repo-");
    const cacheDir = makeTempDir("app-pathmig-cache-");
    mkdirSync(join(root, "pkg"), { recursive: true });
    const legacyEntries: Array<[string, number, number]> = [];
    for (let i = 0; i < 20; i += 1) {
      const rel = `pkg/item_${String(i).padStart(2, "0")}.ts`;
      writeFileSync(join(root, rel), `export const val_${i} = ${i};\n`);
      legacyEntries.push([rel, 30, 1000 + i]);
    }

    // Write legacy v1 paths.json snapshot
    const identity = resolveCanonicalRootIdentity(root);
    await atomicWriteWithFsync(
      join(cacheDir, "paths.json"),
      JSON.stringify({
        version: 1,
        rootKey: identity.rootKey,
        generation: 1,
        builtAt: Date.now(),
        entries: legacyEntries,
      }),
    );

    const pathIndex = new RepositoryPathIndex(root, cacheDir);
    expect(await pathIndex.loadFromSnapshot()).toBe(true);
    expect(existsSync(join(cacheDir, "paths.manifest.json"))).toBe(true);

    // Keyset pagination check
    const page1 = pathIndex.searchPathsPaginated({ pattern: "pkg/item_", limit: 7 });
    expect(page1.items).toHaveLength(7);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextCursor).not.toBeNull();

    const page2 = pathIndex.searchPathsPaginated({ pattern: "pkg/item_", limit: 7, cursor: page1.nextCursor! });
    expect(page2.items).toHaveLength(7);
    const overlap = page2.items.filter((x) => page1.items.some((p) => p.relPath === x.relPath));
    expect(overlap).toHaveLength(0);

    // Multi-metric backpressure telemetry check during trigram build
    const trigram = new ShardedTrigramIndex(root, pathIndex, join(cacheDir, "trigrams"));
    await trigram.buildFullOrIncremental({ shardSize: 10 });
    const stats = trigram.getCacheStats();
    expect(stats.lastPressure).not.toBeNull();
    expect(stats.lastPressure!.heapUsedBytes).toBeGreaterThan(0);
    expect(stats.lastPressure!.rssBytes).toBeGreaterThan(0);
    expect(stats.lastPressure!.externalBytes).toBeGreaterThanOrEqual(0);
    expect(stats.lastPressure!.arrayBuffersBytes).toBeGreaterThanOrEqual(0);
    expect(stats.globalManagedBytes).toBeLessThanOrEqual(SEARCH_BRAIN_GLOBAL_CACHE_BYTES);

    trigram.dispose();
    pathIndex.dispose();
  });
});

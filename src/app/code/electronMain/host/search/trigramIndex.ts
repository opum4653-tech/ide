/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { performance } from "node:perf_hooks";
import { promisify } from "node:util";
import type { SqliteDriver } from "@app/storage";

import { peekBrainStorage } from "../../../../../../packages/agents/brain/src/runtimeStore";
import { getAgentRuntimeConfig } from "../../../../../../packages/agents/main/src/core/agentRuntimeConfig";
import type { BinaryBloomFilter } from "./bloomFilter";
import {
  acquireReaderPin,
  atomicWriteWithFsync,
  collectGarbageGenerations,
  generationDirPath,
  readCompactManifest,
  reconcileSqliteActiveGeneration,
  releaseReaderPin,
  sha256Hex,
  stageSqliteGeneration,
  type CompactRootManifest,
} from "./generationStore";
import {
  ByteBoundedLru,
  CACHE_BUDGET_BYTES,
  searchMemoryCoordinator,
  type MemoryPressureSnapshot,
} from "./memoryBudget";
import type { RepositoryPathIndex } from "./pathIndex";
import { runRipgrepContentSearch } from "./ripgrepAdapter";
import { resolveCanonicalRootIdentity } from "./rootIdentity";
import {
  buildTrigramQueryPlan,
  dataRoot,
  loadShardBloom,
  loadShardDirectory,
  loadShardDocsMeta,
  queryBinaryTrigramShard,
  shardFilesForId,
  type CachedShardDir,
  type ShardDocMeta,
} from "./trigramCodec";
import {
  bloomMatchesAnyClause,
  buildPathAllowedFilter,
  buildTrigramShardBatch,
  linkOrCopyFile,
  verifyCandidatesOnDisk,
  type ShardCatalogDescriptor,
} from "./trigramQuery";
import { isSensitiveOrBinaryRelPath } from "./ripgrepAdapter";
import type { GrepMatchLine, IndexCoverage, TrigramSearchOptions } from "./types";

const execFileAsync = promisify(execFile);

const DEFAULT_SHARD_SIZE = 16_384;
const SOURCE_PRIORITY_EXTS = new Set([
  ".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs",
  ".py", ".rs", ".go", ".java", ".kt", ".cs", ".cpp", ".c", ".h", ".hpp", ".php", ".rb", ".swift",
]);

export type { ShardCatalogDescriptor };

export interface TrigramCatalogDocument {
  version: 2;
  generation: number;
  totalDocs: number;
  shards: ShardCatalogDescriptor[];
  liveOnlyFiles?: string[];
  skippedUnindexableCount?: number;
}

export interface TrigramSearchMetrics {
  matches: GrepMatchLine[];
  truncated: boolean;
  coverage: IndexCoverage;
  shardsQueried: number;
  bloomSkippedShards?: number;
  candidateFiles: number;
  dirtyFilesSearched: number;
  usedLiveFallback: boolean;
  elapsedMs: number;
}

export interface TrigramIndexOptions {
  driver?: SqliteDriver;
}

export class ShardedTrigramIndex {
  private readonly rootKey: string;
  private readonly rootStorageId: string;
  private readonly canonicalRootPath: string;
  private readonly indexDir: string;
  private readonly manifestPath: string;
  private readonly injectedDriver?: SqliteDriver;

  private readonly dirCache: ByteBoundedLru<number, CachedShardDir>;
  private readonly metaCache: ByteBoundedLru<number, ShardDocMeta[]>;
  private readonly bloomCache: ByteBoundedLru<number, BinaryBloomFilter | null>;

  private readonly shardTombstones = new Map<number, Set<number>>();
  private readonly dirtyOverlay = new Set<string>();
  private readonly deletedPaths = new Set<string>();
  private readonly liveOnlyFiles = new Set<string>();

  private activeManifest: CompactRootManifest | null = null;
  private shards: ShardCatalogDescriptor[] = [];
  private totalIndexedDocs = 0;
  private skippedUnindexableCount = 0;
  private nextShardId = 0;
  private generation = 0;
  private headRevision: string | undefined;
  private lastPressureSnapshot: MemoryPressureSnapshot | null = null;
  private loadingPromise: Promise<boolean> | null = null;
  private indexingPromise: Promise<void> | null = null;
  private disposed = false;

  constructor(
    rawRoot: string,
    private readonly pathIndex: RepositoryPathIndex,
    customIndexDir?: string,
    options?: TrigramIndexOptions,
  ) {
    const identity = resolveCanonicalRootIdentity(rawRoot);
    this.rootKey = identity.rootKey;
    this.rootStorageId = identity.rootStorageId;
    this.canonicalRootPath = identity.canonicalRootPath;
    this.injectedDriver = options?.driver;

    const baseRoot = join(dataRoot(), "searchIndex");
    const v2Dir = join(baseRoot, identity.rootStorageId, "trigrams");
    const v1Dir = join(baseRoot, identity.legacySha1RootId, "trigrams");
    this.indexDir = customIndexDir ?? (existsSync(v2Dir) ? v2Dir : existsSync(v1Dir) ? v1Dir : v2Dir);
    mkdirSync(this.indexDir, { recursive: true });
    this.manifestPath = join(this.indexDir, "manifest.json");

    this.dirCache = new ByteBoundedLru<number, CachedShardDir>("trigramDir", CACHE_BUDGET_BYTES.trigramDir, 3);
    this.metaCache = new ByteBoundedLru<number, ShardDocMeta[]>("trigramMeta", CACHE_BUDGET_BYTES.trigramMeta, 2);
    this.bloomCache = new ByteBoundedLru<number, BinaryBloomFilter | null>(
      "trigramBloom",
      Math.floor(CACHE_BUDGET_BYTES.bloomFilters / 2),
      1,
    );
  }

  private resolveDriver(): SqliteDriver | undefined {
    return this.injectedDriver ?? peekBrainStorage()?.driver;
  }

  private getActiveGenerationDir(): string {
    return this.generation > 0 ? generationDirPath(this.indexDir, this.generation) : this.indexDir;
  }

  getCacheStats(): {
    dirCacheBytes: number;
    metaCacheBytes: number;
    bloomCacheBytes: number;
    globalManagedBytes: number;
    lastPressure: MemoryPressureSnapshot | null;
  } {
    return {
      dirCacheBytes: this.dirCache.getCurrentBytes(),
      metaCacheBytes: this.metaCache.getCurrentBytes(),
      bloomCacheBytes: this.bloomCache.getCurrentBytes(),
      globalManagedBytes: searchMemoryCoordinator.getTotalManagedBytes(),
      lastPressure: this.lastPressureSnapshot,
    };
  }

  getGeneration(): number {
    return this.generation;
  }

  getCoverage(): IndexCoverage {
    const pathStats = this.pathIndex.getStats();
    const tombstones = this.countTombstones();
    const indexedFiles = Math.max(0, this.totalIndexedDocs - tombstones);
    const totalKnownFiles = Math.max(indexedFiles, pathStats.totalKnownFiles);
    const indexingInProgress = this.indexingPromise !== null;
    const dirtyCount = this.dirtyOverlay.size;
    const missingFromIndex = Math.max(0, totalKnownFiles - indexedFiles - this.skippedUnindexableCount);

    let status: IndexCoverage["status"] = "live_scanned";
    if (indexedFiles === 0) {
      status = indexingInProgress ? "partially_indexed" : "live_scanned";
    } else if (indexingInProgress || missingFromIndex > 0 || indexedFiles + this.skippedUnindexableCount < totalKnownFiles * 0.99) {
      status = "partially_indexed";
    } else if (dirtyCount > 0 || this.deletedPaths.size > 0) {
      status = "mixed_overlay";
    } else {
      status = "fully_indexed";
    }

    return {
      status,
      totalKnownFiles,
      indexedFiles,
      dirtyOverlayFiles: dirtyCount,
      indexingInProgress,
      usedLiveFallback: status !== "fully_indexed",
      ...(this.headRevision ? { headRevision: this.headRevision } : {}),
    };
  }

  private countTombstones(): number {
    let count = 0;
    for (const set of this.shardTombstones.values()) count += set.size;
    return count;
  }

  private clearCaches(): void {
    this.dirCache.clear();
    this.metaCache.clear();
    this.bloomCache.clear();
  }

  private async getShardBloom(genDir: string, desc: ShardCatalogDescriptor): Promise<BinaryBloomFilter | null> {
    if (this.bloomCache.has(desc.shardId)) {
      return this.bloomCache.get(desc.shardId) ?? null;
    }
    const { bloomPath } = shardFilesForId(genDir, desc.shardId);
    const parsed = await loadShardBloom(bloomPath, desc.bloomSha256 || undefined);
    if (parsed) {
      this.bloomCache.set(desc.shardId, parsed, parsed.byteLength());
    }
    return parsed;
  }

  private async getShardDirAndMeta(
    genDir: string,
    desc: ShardCatalogDescriptor,
    verifyDigests = false,
  ): Promise<{ dir: CachedShardDir; meta: ShardDocMeta[]; shardPath: string } | null> {
    const { shardPath, metaPath } = shardFilesForId(genDir, desc.shardId);
    let dir = this.dirCache.get(desc.shardId);
    if (!dir || verifyDigests) {
      const loadedDir = await loadShardDirectory(shardPath, verifyDigests ? desc.shardSha256 : undefined);
      if (!loadedDir) return null;
      dir = loadedDir;
      this.dirCache.set(desc.shardId, dir, loadedDir.rawBytes);
    }

    let meta = this.metaCache.get(desc.shardId);
    if (!meta || verifyDigests) {
      const loadedMeta = await loadShardDocsMeta(metaPath, verifyDigests ? desc.metaSha256 : undefined);
      if (!loadedMeta || loadedMeta.length !== dir.docCount) return null;
      meta = loadedMeta;
      this.metaCache.set(desc.shardId, meta, Math.max(64, meta.length * 96));
    }

    return { dir, meta, shardPath };
  }

  async loadFromDisk(): Promise<boolean> {
    if (this.shards.length > 0 && this.totalIndexedDocs > 0) return true;
    if (this.loadingPromise) return this.loadingPromise;
    if (!existsSync(this.manifestPath)) return false;

    this.loadingPromise = (async () => {
      try {
        const manifest = await readCompactManifest(this.manifestPath);
        if (
          !manifest ||
          manifest.kind !== "trigram" ||
          (manifest.rootKey !== this.rootKey && manifest.rootKey !== this.canonicalRootPath)
        ) {
          await this.resetCorruptedIndex();
          return false;
        }

        const genDir = generationDirPath(this.indexDir, manifest.generation);
        const catalogPath = join(genDir, manifest.catalogFile);
        if (!existsSync(catalogPath)) {
          await this.resetCorruptedIndex();
          return false;
        }

        const rawCatalog = await readFile(catalogPath);
        if (sha256Hex(rawCatalog) !== manifest.catalogSha256) {
          await this.resetCorruptedIndex();
          return false;
        }

        const catalog = JSON.parse(rawCatalog.toString("utf8")) as TrigramCatalogDocument;
        if (catalog.version !== 2 || catalog.generation !== manifest.generation || !Array.isArray(catalog.shards)) {
          await this.resetCorruptedIndex();
          return false;
        }

        const nextTombstones = new Map<number, Set<number>>();
        let maxId = -1;
        let totalDocs = 0;

        this.clearCaches();
        for (const desc of catalog.shards) {
          const verified = await this.getShardDirAndMeta(genDir, desc, true);
          if (!verified) {
            await this.resetCorruptedIndex();
            return false;
          }
          if (desc.shardId > maxId) maxId = desc.shardId;
          totalDocs += desc.docCount;
          if (desc.tombstones && desc.tombstones.length > 0) {
            nextTombstones.set(desc.shardId, new Set(desc.tombstones));
          }
        }

        this.activeManifest = manifest;
        this.shards = catalog.shards;
        this.shardTombstones.clear();
        for (const [k, v] of nextTombstones) this.shardTombstones.set(k, v);
        this.generation = manifest.generation;
        this.totalIndexedDocs = totalDocs;
        this.skippedUnindexableCount = catalog.skippedUnindexableCount ?? 0;
        this.liveOnlyFiles.clear();
        for (const rel of catalog.liveOnlyFiles ?? []) {
          this.liveOnlyFiles.add(rel);
        }
        this.headRevision = manifest.headRevision;
        this.nextShardId = maxId + 1;

        const driver = this.resolveDriver();
        await reconcileSqliteActiveGeneration(driver, this.rootKey, manifest.generation).catch(() => undefined);
        await collectGarbageGenerations({
          baseDir: this.indexDir,
          rootKey: this.rootKey,
          activeGeneration: manifest.generation,
          driver,
        }).catch(() => undefined);

        return this.shards.length > 0;
      } catch {
        await this.resetCorruptedIndex();
        return false;
      }
    })().finally(() => {
      this.loadingPromise = null;
    });

    return this.loadingPromise;
  }

  private async resetCorruptedIndex(): Promise<void> {
    this.activeManifest = null;
    this.shards = [];
    this.totalIndexedDocs = 0;
    this.skippedUnindexableCount = 0;
    this.shardTombstones.clear();
    this.clearCaches();
    this.nextShardId = 0;
    this.generation = 0;
    try {
      rmSync(this.indexDir, { recursive: true, force: true });
      mkdirSync(this.indexDir, { recursive: true });
    } catch {
      // Ignore cleanup issues
    }
  }

  notifyFileChanged(relPath: string): void {
    const norm = relPath.replace(/\\/g, "/").replace(/^\.\//, "");
    if (!norm) return;
    this.deletedPaths.delete(norm);
    this.dirtyOverlay.add(norm);
  }

  notifyFileDeleted(relPath: string): void {
    const norm = relPath.replace(/\\/g, "/").replace(/^\.\//, "");
    if (!norm) return;
    this.dirtyOverlay.delete(norm);
    this.deletedPaths.add(norm);
  }

  async reconcileWithGit(): Promise<{ branchChanged: boolean; reconciledPaths: number }> {
    const rev = await this.pathIndex.refreshHeadRevision();
    let branchChanged = false;
    if (rev.head && this.headRevision && rev.head !== this.headRevision) {
      branchChanged = true;
      await this.pathIndex.ensureBuilt({ force: true });
      await this.buildFullOrIncremental({ force: true, maxShardSize: DEFAULT_SHARD_SIZE });
      return { branchChanged: true, reconciledPaths: this.pathIndex.getStats().totalKnownFiles };
    }
    if (rev.head) this.headRevision = rev.head;

    try {
      const { stdout } = await execFileAsync("git", ["status", "--porcelain"], {
        cwd: this.canonicalRootPath,
        timeout: 2000,
        maxBuffer: 8 * 1024 * 1024,
        windowsHide: true,
      });
      let reconciled = 0;
      for (const line of stdout.split(/\r?\n/u)) {
        if (line.length < 4) continue;
        const status = line.slice(0, 2);
        const rawPath = line.slice(3).trim();
        const arrowIdx = rawPath.indexOf(" -> ");
        if (arrowIdx >= 0) {
          const oldPath = rawPath.slice(0, arrowIdx).replace(/^"|"$/g, "");
          const newPath = rawPath.slice(arrowIdx + 4).replace(/^"|"$/g, "");
          this.notifyFileDeleted(oldPath);
          this.pathIndex.deleteLiveFile(oldPath);
          this.notifyFileChanged(newPath);
          this.pathIndex.upsertLiveFile(newPath, 0, Date.now());
          reconciled += 2;
        } else {
          const clean = rawPath.replace(/^"|"$/g, "");
          if (status.includes("D")) {
            this.notifyFileDeleted(clean);
            this.pathIndex.deleteLiveFile(clean);
          } else {
            this.notifyFileChanged(clean);
            this.pathIndex.upsertLiveFile(clean, 0, Date.now());
          }
          reconciled += 1;
        }
      }
      return { branchChanged, reconciledPaths: reconciled };
    } catch {
      return { branchChanged, reconciledPaths: 0 };
    }
  }

  async buildFullOrIncremental(
    options: { shardSize?: number; maxShardSize?: number; force?: boolean; yieldEveryBatches?: boolean; signal?: AbortSignal } = {},
  ): Promise<{ indexedFiles: number; shardsBuilt: number; durationMs: number }> {
    const start = performance.now();
    await this.pathIndex.ensureBuilt({ signal: options.signal });

    const shardSize = Math.max(1, Math.min(60_000, options.shardSize ?? options.maxShardSize ?? DEFAULT_SHARD_SIZE));
    const hasChanges = this.dirtyOverlay.size > 0 || this.deletedPaths.size > 0;
    const isFreshBuild = options.force || this.shards.length === 0;

    if (!isFreshBuild && !hasChanges && this.totalIndexedDocs + this.skippedUnindexableCount >= this.pathIndex.getStats().totalKnownFiles) {
      return { indexedFiles: 0, shardsBuilt: 0, durationMs: performance.now() - start };
    }

    const driver = this.resolveDriver();
    const nextGen = Math.max(this.generation + 1, (this.activeManifest?.generation ?? 0) + 1);
    const nextGenDir = generationDirPath(this.indexDir, nextGen);
    mkdirSync(nextGenDir, { recursive: true });
    await stageSqliteGeneration(driver, this.rootKey, nextGen, "staging").catch(() => undefined);

    const shieldSensitive = getAgentRuntimeConfig().autoShieldSensitiveFiles;
    const nextDescriptors: ShardCatalogDescriptor[] = [];
    let nextShardSeq = isFreshBuild ? 0 : this.nextShardId;
    let totalIndexed = 0;
    let totalDocsInGen = 0;
    let shardsBuilt = 0;
    let skipped = isFreshBuild ? 0 : this.skippedUnindexableCount;
    const nextLiveOnlyFiles = new Set<string>(isFreshBuild ? [] : this.liveOnlyFiles);

    if (!isFreshBuild && hasChanges) {
      const oldGenDir = this.getActiveGenerationDir();
      const invalidated = new Set<string>([...this.dirtyOverlay, ...this.deletedPaths]);
      for (const rel of invalidated) {
        nextLiveOnlyFiles.delete(rel);
      }
      for (const oldDesc of this.shards) {
        if (this.disposed || options.signal?.aborted) break;
        const oldFiles = shardFilesForId(oldGenDir, oldDesc.shardId);
        const newFiles = shardFilesForId(nextGenDir, oldDesc.shardId);
        const meta = await loadShardDocsMeta(oldFiles.metaPath);
        if (!meta) continue;

        const tombs = new Set<number>(oldDesc.tombstones ?? []);
        const oldTombs = this.shardTombstones.get(oldDesc.shardId);
        if (oldTombs) {
          for (const t of oldTombs) tombs.add(t);
        }
        for (let i = 0; i < meta.length; i += 1) {
          const item = meta[i];
          if (item && invalidated.has(item.relPath)) tombs.add(i);
        }
        if (tombs.size >= oldDesc.docCount) continue;

        await linkOrCopyFile(oldFiles.shardPath, newFiles.shardPath);
        await linkOrCopyFile(oldFiles.metaPath, newFiles.metaPath);
        if (existsSync(oldFiles.bloomPath)) {
          await linkOrCopyFile(oldFiles.bloomPath, newFiles.bloomPath);
        }
        nextDescriptors.push({
          ...oldDesc,
          ...(tombs.size > 0 ? { tombstones: [...tombs] } : {}),
        });
        totalDocsInGen += oldDesc.docCount;
      }
    }

    const flushBatch = async (relBatch: string[]): Promise<void> => {
      if (relBatch.length === 0 || this.disposed || options.signal?.aborted) return;
      const res = await buildTrigramShardBatch({
        relBatch,
        rootKey: this.rootKey,
        canonicalRootPath: this.canonicalRootPath,
        nextGenDir,
        shardId: nextShardSeq,
        shieldSensitive,
        yieldEveryBatches: options.yieldEveryBatches,
        isDisposed: () => this.disposed,
        signal: options.signal,
      });
      totalIndexed += res.indexedCount;
      skipped += res.skippedCount;
      for (const rel of res.liveOnlyRelPaths) {
        nextLiveOnlyFiles.add(rel);
      }
      if (res.lastPressure) this.lastPressureSnapshot = res.lastPressure;
      if (res.descriptor) {
        nextShardSeq += 1;
        nextDescriptors.push(res.descriptor);
        totalDocsInGen += res.descriptor.docCount;
        shardsBuilt += 1;
      }
    };

    if (isFreshBuild || (!hasChanges && this.totalIndexedDocs + skipped < this.pathIndex.getStats().totalKnownFiles)) {
      for (const wantSource of [true, false]) {
        if (this.disposed || options.signal?.aborted) break;
        let batch: string[] = [];
        for await (const rel of this.pathIndex.streamLiveRelPaths()) {
          if (this.disposed || options.signal?.aborted) break;
          if (SOURCE_PRIORITY_EXTS.has(extname(rel).toLowerCase()) !== wantSource) continue;
          batch.push(rel);
          if (batch.length >= shardSize) {
            await flushBatch(batch);
            batch = [];
          }
        }
        if (batch.length > 0) await flushBatch(batch);
      }
    } else if (hasChanges) {
      const dirtyList = [...this.dirtyOverlay];
      for (let i = 0; i < dirtyList.length; i += shardSize) {
        await flushBatch(dirtyList.slice(i, i + shardSize));
      }
    }

    if (this.disposed || options.signal?.aborted) {
      return { indexedFiles: totalIndexed, shardsBuilt, durationMs: performance.now() - start };
    }

    const headRev = this.pathIndex.getStats().headRevision ?? this.headRevision;
    const catalogFile = "shards.catalog.json";
    const catalogDoc: TrigramCatalogDocument = {
      version: 2,
      generation: nextGen,
      totalDocs: totalDocsInGen,
      shards: nextDescriptors,
      ...(nextLiveOnlyFiles.size > 0 ? { liveOnlyFiles: [...nextLiveOnlyFiles] } : {}),
      ...(skipped > 0 ? { skippedUnindexableCount: skipped } : {}),
    };
    const catWrite = await atomicWriteWithFsync(join(nextGenDir, catalogFile), JSON.stringify(catalogDoc));
    await stageSqliteGeneration(driver, this.rootKey, nextGen, "staged_verified", catWrite.sha256, totalDocsInGen).catch(
      () => undefined,
    );

    const builtAt = Date.now();
    const manifest: CompactRootManifest = {
      formatVersion: 2,
      kind: "trigram",
      rootKey: this.rootKey,
      rootStorageId: this.rootStorageId,
      generation: nextGen,
      totalDocs: totalDocsInGen,
      unitCount: nextDescriptors.length,
      catalogFile,
      catalogSha256: catWrite.sha256,
      bloomEnabled: true,
      ...(headRev ? { headRevision: headRev } : {}),
      builtAt,
    };
    await atomicWriteWithFsync(this.manifestPath, JSON.stringify(manifest));

    this.clearCaches();
    this.dirtyOverlay.clear();
    this.deletedPaths.clear();
    this.shardTombstones.clear();
    for (const d of nextDescriptors) {
      if (d.tombstones && d.tombstones.length > 0) {
        this.shardTombstones.set(d.shardId, new Set(d.tombstones));
      }
    }
    this.activeManifest = manifest;
    this.shards = nextDescriptors;
    this.generation = nextGen;
    this.totalIndexedDocs = totalDocsInGen;
    this.skippedUnindexableCount = skipped;
    this.liveOnlyFiles.clear();
    for (const rel of nextLiveOnlyFiles) {
      this.liveOnlyFiles.add(rel);
    }
    this.nextShardId = nextShardSeq;
    this.headRevision = headRev;

    await reconcileSqliteActiveGeneration(driver, this.rootKey, nextGen).catch(() => undefined);
    await collectGarbageGenerations({
      baseDir: this.indexDir,
      rootKey: this.rootKey,
      activeGeneration: nextGen,
      driver,
    }).catch(() => undefined);

    return {
      indexedFiles: totalIndexed,
      shardsBuilt,
      durationMs: performance.now() - start,
    };
  }

  startBackgroundIndexing(): Promise<void> {
    if (this.indexingPromise || this.disposed) {
      return this.indexingPromise ?? Promise.resolve();
    }
    this.indexingPromise = (async () => {
      if (this.shards.length === 0) await this.loadFromDisk();
      await this.buildFullOrIncremental({ yieldEveryBatches: true });
    })()
      .catch(() => undefined)
      .finally(() => {
        this.indexingPromise = null;
      });
    return this.indexingPromise;
  }

  async flushDirtyOverlayIfNeeded(threshold = 128): Promise<void> {
    if (this.dirtyOverlay.size < threshold) return;
    await this.buildFullOrIncremental({ shardSize: DEFAULT_SHARD_SIZE });
  }

  async search(options: TrigramSearchOptions): Promise<TrigramSearchMetrics> {
    const start = performance.now();
    const pattern = options.pattern ?? "";
    if (!pattern) {
      return {
        matches: [],
        truncated: false,
        coverage: this.getCoverage(),
        shardsQueried: 0,
        bloomSkippedShards: 0,
        candidateFiles: 0,
        dirtyFilesSearched: 0,
        usedLiveFallback: false,
        elapsedMs: performance.now() - start,
      };
    }

    const literal = Boolean(options.literal);
    const ignoreCase = Boolean(options.ignoreCase);
    const maxMatches = Math.max(1, Math.min(1000, options.maxMatches ?? 100));
    const contextLines = Math.max(0, Math.min(10, Math.floor(options.contextLines ?? 0)));
    const pathAllowed = buildPathAllowedFilter(options.subPath, options.glob);
    const plan = buildTrigramQueryPlan(pattern, literal);
    const cov = this.getCoverage();

    if (!plan || this.shards.length === 0 || (cov.status === "partially_indexed" && cov.totalKnownFiles - cov.indexedFiles > 2000)) {
      const live = await runRipgrepContentSearch(this.canonicalRootPath, {
        pattern,
        literal,
        ignoreCase,
        glob: options.glob,
        subPath: options.subPath,
        contextLines,
        maxMatches,
        signal: options.signal,
      });
      return {
        matches: live.matches,
        truncated: live.truncated,
        coverage: { ...cov, usedLiveFallback: true },
        shardsQueried: 0,
        bloomSkippedShards: 0,
        candidateFiles: 0,
        dirtyFilesSearched: 0,
        usedLiveFallback: true,
        elapsedMs: performance.now() - start,
      };
    }

    const activeGen = this.generation;
    const genDir = this.getActiveGenerationDir();
    const activeShards = [...this.shards];
    const driver = this.resolveDriver();
    const pin = activeGen > 0 ? await acquireReaderPin(this.indexDir, this.rootKey, activeGen, driver) : null;

    let shardsQueried = 0;
    let bloomSkippedShards = 0;
    const candidateRelSet = new Set<string>();

    try {
      const shardResults = await Promise.all(
        activeShards.map(async (desc) => {
          if (options.signal?.aborted) return [];
          if (this.activeManifest?.bloomEnabled !== false) {
            const bloom = await this.getShardBloom(genDir, desc);
            if (bloom && !bloomMatchesAnyClause(bloom, plan.orClauses)) {
              bloomSkippedShards += 1;
              return [];
            }
          }

          const loaded = await this.getShardDirAndMeta(genDir, desc, false);
          if (!loaded) return [];
          shardsQueried += 1;
          const docIds = await queryBinaryTrigramShard(loaded.shardPath, loaded.dir, plan);
          const tombstones = this.shardTombstones.get(desc.shardId);
          const hits: string[] = [];
          for (const docId of docIds) {
            if (tombstones?.has(docId)) continue;
            const doc = loaded.meta[docId];
            if (!doc || this.deletedPaths.has(doc.relPath) || this.dirtyOverlay.has(doc.relPath)) continue;
            if (pathAllowed(doc.relPath)) hits.push(doc.relPath);
          }
          return hits;
        }),
      );
      for (const rels of shardResults) {
        for (const rel of rels) candidateRelSet.add(rel);
      }
    } finally {
      if (pin) await releaseReaderPin(pin, driver);
    }

    let dirtySearched = 0;
    for (const rel of this.dirtyOverlay) {
      if (!this.deletedPaths.has(rel) && pathAllowed(rel)) {
        candidateRelSet.add(rel);
        dirtySearched += 1;
      }
    }

    // Include live-only large text files (>512KB up to 4MB, e.g. bundled JS) that were skipped from trigram shards.
    if (this.liveOnlyFiles.size > 0) {
      const shieldSensitive = getAgentRuntimeConfig().autoShieldSensitiveFiles;
      for (const rel of this.liveOnlyFiles) {
        if (
          !this.deletedPaths.has(rel) &&
          !this.dirtyOverlay.has(rel) &&
          !isSensitiveOrBinaryRelPath(rel, shieldSensitive) &&
          pathAllowed(rel)
        ) {
          candidateRelSet.add(rel);
        }
      }
    }

    const candidates = [...candidateRelSet];
    const verified = await verifyCandidatesOnDisk({
      canonicalRootPath: this.canonicalRootPath,
      candidates,
      pattern,
      literal,
      ignoreCase,
      maxMatches,
      contextLines,
      signal: options.signal,
    });

    return {
      matches: verified.matches,
      truncated: verified.truncated,
      coverage: cov,
      shardsQueried,
      bloomSkippedShards,
      candidateFiles: candidates.length,
      dirtyFilesSearched: dirtySearched,
      usedLiveFallback: false,
      elapsedMs: performance.now() - start,
    };
  }

  dispose(): void {
    this.disposed = true;
    this.dirCache.dispose();
    this.metaCache.dispose();
    this.bloomCache.dispose();
  }
}

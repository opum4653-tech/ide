/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";
import { promisify } from "node:util";
import { minimatch } from "minimatch";
import { BinaryBloomFilter } from "./bloomFilter";
import {
  acquireReaderPin,
  atomicWriteWithFsync,
  collectGarbageGenerations,
  generationDirPath,
  readCompactManifest,
  releaseReaderPin,
  sha256Hex,
  type CompactRootManifest,
} from "./generationStore";
import {
  ByteBoundedLru,
  CACHE_BUDGET_BYTES,
  MAX_PATH_PAGE_DECODED_BYTES,
  MAX_PATH_PAGE_ENTRIES,
  MAX_PATH_PAGE_SERIALIZED_BYTES,
} from "./memoryBudget";
import { listWorkspaceRelPathsRg, streamWorkspaceRelPathsRgNul } from "./ripgrepAdapter";
import { resolveCanonicalRootIdentity } from "./rootIdentity";
import { dataRoot, loadWorkspaceIgnore } from "./trigramCodec";
import type { PathIndexEntry } from "./types";

const execFileAsync = promisify(execFile);

const TEST_PATH_RE = /(?:^|\/)(?:test|tests|__tests__|spec|__mocks__)\/|\.(?:test|spec|e2e)\.[^.]+$/i;
const CONFIG_EXT_RE = /\.(?:json|ya?ml|toml|ini|env|config|lock|xml)$/i;
const BASENAME_BUCKETS = 64;
const MAGIC_PTPG = 0x47505450; // "PTPG" LE

export interface PathQueryOptions {
  pattern?: string;
  subPath?: string;
  ext?: string;
  limit?: number;
  includeTests?: boolean;
  cursor?: string;
}

export interface PathPageDescriptor {
  pageId: number;
  file: string;
  bloomFile: string;
  entryCount: number;
  serializedBytes: number;
  sha256: string;
  bloomSha256: string;
}

export interface PathCatalogDocument {
  version: 2;
  generation: number;
  pages: PathPageDescriptor[];
}

interface LegacyPathSnapshot {
  version: number;
  rootKey: string;
  headRevision?: string;
  generation: number;
  builtAt: number;
  entries: Array<[string, number, number]>;
}

function fnv1a32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function makePathEntry(
  id: number,
  relPath: string,
  sizeBytes: number,
  mtimeMs: number,
  generation: number,
): PathIndexEntry {
  const norm = relPath.replace(/\\/g, "/").replace(/^\.\//, "");
  const lowerRel = norm.toLowerCase();
  const baseName = basename(norm);
  const dir = dirname(norm);
  const ext = extname(baseName).toLowerCase();
  return {
    id,
    relPath: norm,
    lowerRel,
    baseName,
    lowerBase: baseName.toLowerCase(),
    dirPath: dir === "." ? "" : dir,
    ext,
    sizeBytes,
    mtimeMs,
    isTest: TEST_PATH_RE.test(lowerRel),
    isConfig: CONFIG_EXT_RE.test(ext),
    generation,
  };
}

function encodePathPage(entries: readonly PathIndexEntry[]): Buffer {
  let totalPayload = 8; // magic + count
  const relBuffers: Buffer[] = new Array(entries.length);
  for (let i = 0; i < entries.length; i += 1) {
    const rb = Buffer.from(entries[i]!.relPath, "utf8");
    relBuffers[i] = rb;
    totalPayload += 4 + rb.length + 16; // relLen + relBytes + sizeBytes(f64) + mtimeMs(f64)
  }

  const out = Buffer.allocUnsafe(totalPayload);
  out.writeUInt32LE(MAGIC_PTPG, 0);
  out.writeUInt32LE(entries.length >>> 0, 4);
  let pos = 8;
  for (let i = 0; i < entries.length; i += 1) {
    const rb = relBuffers[i]!;
    const e = entries[i]!;
    out.writeUInt32LE(rb.length >>> 0, pos);
    pos += 4;
    rb.copy(out, pos);
    pos += rb.length;
    out.writeDoubleLE(e.sizeBytes, pos);
    pos += 8;
    out.writeDoubleLE(e.mtimeMs, pos);
    pos += 8;
  }
  return out;
}

function decodePathPage(
  buf: Buffer,
  pageId: number,
  generation: number,
): { entries: PathIndexEntry[]; decodedBytes: number } | null {
  if (buf.length < 8 || buf.readUInt32LE(0) !== MAGIC_PTPG) return null;
  const count = buf.readUInt32LE(4);
  const entries = new Array<PathIndexEntry>(count);
  let pos = 8;
  let decodedBytes = 0;

  for (let i = 0; i < count; i += 1) {
    if (pos + 20 > buf.length) return null;
    const relLen = buf.readUInt32LE(pos);
    pos += 4;
    if (pos + relLen + 16 > buf.length) return null;
    const rel = buf.subarray(pos, pos + relLen).toString("utf8");
    pos += relLen;
    const sizeBytes = buf.readDoubleLE(pos);
    pos += 8;
    const mtimeMs = buf.readDoubleLE(pos);
    pos += 8;

    const entry = makePathEntry(pageId * MAX_PATH_PAGE_ENTRIES + i, rel, sizeBytes, mtimeMs, generation);
    entries[i] = entry;
    decodedBytes += 128 + rel.length * 4;
  }
  return { entries, decodedBytes };
}

/**
 * Byte-bounded disk-paged repository path index with compact O(1) root manifest,
 * partitioned basename buckets, per-page CRC-checked Bloom pre-checks, and LRU eviction.
 */
export class RepositoryPathIndex {
  private readonly rootKey: string;
  private readonly canonicalRootPath: string;
  private readonly rootStorageId: string;
  private readonly baseDir: string;
  private readonly manifestFile: string;
  private readonly legacySnapshotFile: string;

  private activeManifest: CompactRootManifest | null = null;
  private activeCatalog: PathCatalogDocument | null = null;
  private readonly deletedPaths = new Set<string>();
  private readonly dirtyOverlay = new Map<string, PathIndexEntry>();
  private generation = 0;
  private headRevision: string | undefined;
  private builtAt = 0;
  private totalDocs = 0;
  private building: Promise<void> | null = null;

  private readonly pageCache = new ByteBoundedLru<number, PathIndexEntry[]>(
    "pathIndex.pages",
    CACHE_BUDGET_BYTES.pathPages,
    2,
    MAX_PATH_PAGE_DECODED_BYTES,
  );
  private readonly bloomCache = new ByteBoundedLru<number, BinaryBloomFilter | null>(
    "pathIndex.blooms",
    Math.floor(CACHE_BUDGET_BYTES.bloomFilters / 2),
    3,
  );
  private readonly bucketCache = new ByteBoundedLru<number, Record<string, number[]>>(
    "pathIndex.buckets",
    Math.floor(CACHE_BUDGET_BYTES.catalogAndBasename / 2),
    4,
  );

  constructor(rawRoot: string, indexDir?: string) {
    const identity = resolveCanonicalRootIdentity(rawRoot);
    this.rootKey = identity.rootKey;
    this.canonicalRootPath = identity.canonicalRootPath;
    this.rootStorageId = identity.rootStorageId;
    const baseRoot = join(dataRoot(), "searchIndex");
    const v2Dir = join(baseRoot, identity.rootStorageId);
    const v1Dir = join(baseRoot, identity.legacySha1RootId);
    this.baseDir = indexDir ?? (existsSync(v2Dir) ? v2Dir : existsSync(v1Dir) ? v1Dir : v2Dir);
    mkdirSync(this.baseDir, { recursive: true });
    this.manifestFile = join(this.baseDir, "paths.manifest.json");
    this.legacySnapshotFile = join(this.baseDir, "paths.json");
  }

  getRootKey(): string {
    return this.rootKey;
  }

  getCanonicalRootPath(): string {
    return this.canonicalRootPath;
  }

  getCacheStats(): { pageCacheBytes: number; bloomCacheBytes: number; bucketCacheBytes: number } {
    return {
      pageCacheBytes: this.pageCache.getCurrentBytes(),
      bloomCacheBytes: this.bloomCache.getCurrentBytes(),
      bucketCacheBytes: this.bucketCache.getCurrentBytes(),
    };
  }

  getStats(): {
    totalKnownFiles: number;
    dirtyOverlayCount: number;
    deletedCount: number;
    generation: number;
    builtAt: number;
    headRevision?: string;
    pageCount?: number;
  } {
    return {
      totalKnownFiles: Math.max(0, this.totalDocs - this.deletedPaths.size + this.dirtyOverlay.size),
      dirtyOverlayCount: this.dirtyOverlay.size,
      deletedCount: this.deletedPaths.size,
      generation: this.generation,
      builtAt: this.builtAt,
      ...(this.headRevision ? { headRevision: this.headRevision } : {}),
      ...(this.activeCatalog ? { pageCount: this.activeCatalog.pages.length } : {}),
    };
  }

  isWarm(): boolean {
    return this.builtAt > 0 && (this.totalDocs > 0 || this.dirtyOverlay.size > 0);
  }

  dispose(): void {
    this.pageCache.dispose();
    this.bloomCache.dispose();
    this.bucketCache.dispose();
  }

  private clearInMemoryCaches(): void {
    this.pageCache.clear();
    this.bloomCache.clear();
    this.bucketCache.clear();
  }

  private loadPageSync(pageId: number): PathIndexEntry[] | null {
    const cached = this.pageCache.get(pageId);
    if (cached) return cached;
    if (!this.activeCatalog || !this.activeManifest) return null;
    const desc = this.activeCatalog.pages.find((p) => p.pageId === pageId);
    if (!desc) return null;
    const filePath = join(generationDirPath(this.baseDir, this.activeManifest.generation), desc.file);
    try {
      const buf = readFileSync(filePath);
      if (sha256Hex(buf) !== desc.sha256) return null;
      const decoded = decodePathPage(buf, pageId, this.activeManifest.generation);
      if (!decoded) return null;
      this.pageCache.set(pageId, decoded.entries, decoded.decodedBytes);
      return decoded.entries;
    } catch {
      return null;
    }
  }

  private loadPageBloomSync(pageId: number): BinaryBloomFilter | null {
    if (this.bloomCache.has(pageId)) return this.bloomCache.get(pageId) ?? null;
    if (!this.activeCatalog || !this.activeManifest || !this.activeManifest.bloomEnabled) return null;
    const desc = this.activeCatalog.pages.find((p) => p.pageId === pageId);
    if (!desc) return null;
    const filePath = join(generationDirPath(this.baseDir, this.activeManifest.generation), desc.bloomFile);
    try {
      const buf = readFileSync(filePath);
      if (sha256Hex(buf) !== desc.bloomSha256) return null;
      const parsed = BinaryBloomFilter.deserialize(buf);
      if (parsed) {
        this.bloomCache.set(pageId, parsed, parsed.byteLength());
      }
      return parsed;
    } catch {
      return null;
    }
  }

  private loadBasenameBucketSync(bucketId: number): Record<string, number[]> | null {
    const cached = this.bucketCache.get(bucketId);
    if (cached) return cached;
    if (!this.activeManifest) return null;
    const bucketPath = join(generationDirPath(this.baseDir, this.activeManifest.generation), `base_${bucketId}.json`);
    if (!existsSync(bucketPath)) return {};
    try {
      const raw = readFileSync(bucketPath, "utf8");
      const parsed = JSON.parse(raw) as Record<string, number[]>;
      this.bucketCache.set(bucketId, parsed, Buffer.byteLength(raw, "utf8") * 2);
      return parsed;
    } catch {
      return null;
    }
  }

  async loadFromSnapshot(): Promise<boolean> {
    const manifest = await readCompactManifest(this.manifestFile);
    if (
      manifest &&
      manifest.kind === "path" &&
      (manifest.rootKey === this.rootKey || manifest.rootKey === this.canonicalRootPath)
    ) {
      try {
        const genDir = generationDirPath(this.baseDir, manifest.generation);
        const catalogPath = join(genDir, manifest.catalogFile);
        const catalogRaw = await readFile(catalogPath, "utf8");
        if (sha256Hex(catalogRaw) !== manifest.catalogSha256) {
          return false;
        }
        const catalog = JSON.parse(catalogRaw) as PathCatalogDocument;
        if (catalog.version !== 2 || !Array.isArray(catalog.pages)) {
          return false;
        }

        // Verify referenced page files exist before swapping active manifest
        for (const p of catalog.pages) {
          if (!existsSync(join(genDir, p.file))) return false;
        }

        this.clearInMemoryCaches();
        this.deletedPaths.clear();
        this.dirtyOverlay.clear();
        this.activeManifest = manifest;
        this.activeCatalog = catalog;
        this.generation = manifest.generation;
        this.headRevision = manifest.headRevision;
        this.builtAt = manifest.builtAt;
        this.totalDocs = manifest.totalDocs;
        return true;
      } catch {
        return false;
      }
    }

    // Legacy v1 fallback: load & idempotently migrate to v2 paged layout
    if (!existsSync(this.legacySnapshotFile)) return false;
    try {
      const raw = await readFile(this.legacySnapshotFile, "utf8");
      const snap = JSON.parse(raw) as LegacyPathSnapshot;
      const matchesRoot = snap.rootKey === this.rootKey || snap.rootKey === this.canonicalRootPath;
      if (snap.version !== 1 || !matchesRoot || !Array.isArray(snap.entries)) {
        return false;
      }
      await this.publishPagesFromTupleStream(
        (async function* () {
          for (const tuple of snap.entries) {
            yield [tuple[0], tuple[1], tuple[2]] as const;
          }
        })(),
        snap.headRevision,
        Math.max(1, snap.generation || 1),
      );
      return true;
    } catch {
      return false;
    }
  }

  private async publishPagesFromTupleStream(
    tuples: AsyncIterable<readonly [string, number, number]>,
    headRevision: string | undefined,
    nextGeneration: number,
  ): Promise<void> {
    const genDir = generationDirPath(this.baseDir, nextGeneration);
    mkdirSync(genDir, { recursive: true });

    const pageDescriptors: PathPageDescriptor[] = [];
    const bucketMaps: Array<Record<string, number[]>> = Array.from({ length: BASENAME_BUCKETS }, () => ({}));

    let pageId = 0;
    let totalDocs = 0;
    let currentEntries: PathIndexEntry[] = [];
    let approxSerializedBytes = 8;

    const flushPage = async () => {
      if (currentEntries.length === 0) return;
      const pid = pageId++;
      const encoded = encodePathPage(currentEntries);
      // 2 keys inserted per entry (lowerBase + lowerRel) -> size filter for 2N items (~0.8% FPR)
      const bloom = new BinaryBloomFilter(currentEntries.length * 2, 10, 7);
      for (const e of currentEntries) {
        bloom.addString(e.lowerBase);
        bloom.addString(e.lowerRel);
        const bucketId = fnv1a32(e.lowerBase) % BASENAME_BUCKETS;
        const map = bucketMaps[bucketId]!;
        let arr = map[e.lowerBase];
        if (!arr) {
          arr = [];
          map[e.lowerBase] = arr;
        }
        if (arr[arr.length - 1] !== pid) arr.push(pid);
      }
      const file = `page_${pid}.bin`;
      const bloomFile = `page_${pid}.bloom`;
      const pageWrite = await atomicWriteWithFsync(join(genDir, file), encoded);
      const bloomWrite = await atomicWriteWithFsync(join(genDir, bloomFile), bloom.serialize());
      pageDescriptors.push({
        pageId: pid,
        file,
        bloomFile,
        entryCount: currentEntries.length,
        serializedBytes: pageWrite.bytes,
        sha256: pageWrite.sha256,
        bloomSha256: bloomWrite.sha256,
      });
      currentEntries = [];
      approxSerializedBytes = 8;
    };

    for await (const [relPath, sizeBytes, mtimeMs] of tuples) {
      const entry = makePathEntry(totalDocs, relPath, sizeBytes, mtimeMs, nextGeneration);
      const entryBytes = Buffer.byteLength(entry.relPath, "utf8") + 20;
      if (
        currentEntries.length > 0 &&
        (currentEntries.length >= MAX_PATH_PAGE_ENTRIES ||
          approxSerializedBytes + entryBytes > MAX_PATH_PAGE_SERIALIZED_BYTES)
      ) {
        await flushPage();
      }
      currentEntries.push(entry);
      approxSerializedBytes += entryBytes;
      totalDocs += 1;
    }
    await flushPage();

    // Flush partitioned basename buckets cleanly
    for (let b = 0; b < BASENAME_BUCKETS; b += 1) {
      const map = bucketMaps[b]!;
      if (Object.keys(map).length === 0) continue;
      await atomicWriteWithFsync(join(genDir, `base_${b}.json`), JSON.stringify(map));
    }

    const catalogFile = "pages.catalog.json";
    const catalogDoc: PathCatalogDocument = {
      version: 2,
      generation: nextGeneration,
      pages: pageDescriptors,
    };
    const catWrite = await atomicWriteWithFsync(join(genDir, catalogFile), JSON.stringify(catalogDoc));

    const builtAt = Date.now();
    const manifest: CompactRootManifest = {
      formatVersion: 2,
      kind: "path",
      rootKey: this.rootKey,
      rootStorageId: this.rootStorageId,
      generation: nextGeneration,
      totalDocs,
      unitCount: pageDescriptors.length,
      catalogFile,
      catalogSha256: catWrite.sha256,
      bloomEnabled: true,
      ...(headRevision ? { headRevision } : {}),
      builtAt,
    };

    // Authoritative commit point: compact root manifest flip
    await atomicWriteWithFsync(this.manifestFile, JSON.stringify(manifest));

    this.clearInMemoryCaches();
    this.deletedPaths.clear();
    this.dirtyOverlay.clear();
    this.activeManifest = manifest;
    this.activeCatalog = catalogDoc;
    this.generation = nextGeneration;
    this.headRevision = headRevision;
    this.builtAt = builtAt;
    this.totalDocs = totalDocs;

    await collectGarbageGenerations({
      baseDir: this.baseDir,
      rootKey: this.rootKey,
      activeGeneration: nextGeneration,
    }).catch(() => undefined);
  }

  upsertLiveFile(relPath: string, sizeBytes: number, mtimeMs: number): void {
    const norm = relPath.replace(/\\/g, "/").replace(/^\.\//, "");
    if (!norm) return;
    this.deletedPaths.delete(norm);
    this.generation += 1;
    const entry = makePathEntry(-1, norm, sizeBytes, mtimeMs, this.generation);
    this.dirtyOverlay.set(norm, entry);
  }

  deleteLiveFile(relPath: string): void {
    const norm = relPath.replace(/\\/g, "/").replace(/^\.\//, "");
    if (!norm) return;
    this.dirtyOverlay.delete(norm);
    this.deletedPaths.add(norm);
  }

  async refreshHeadRevision(): Promise<{ changed: boolean; head?: string }> {
    try {
      const { stdout } = await execFileAsync("git", ["rev-parse", "HEAD"], {
        cwd: this.canonicalRootPath,
        timeout: 1500,
        windowsHide: true,
      });
      const next = stdout.trim();
      const changed = Boolean(this.headRevision && next && this.headRevision !== next);
      this.headRevision = next || undefined;
      return { changed, head: this.headRevision };
    } catch {
      return { changed: false };
    }
  }

  async ensureBuilt(options: { force?: boolean; includeStats?: boolean; signal?: AbortSignal } = {}): Promise<void> {
    if (!options.force && this.isWarm()) return;
    if (this.building) return this.building;

    this.building = (async () => {
      if (!options.force && this.totalDocs === 0) {
        const loaded = await this.loadFromSnapshot();
        if (loaded) {
          const rev = await this.refreshHeadRevision();
          if (!rev.changed) return;
        }
      }

      const rootPath = this.canonicalRootPath;
      const rev = await this.refreshHeadRevision();
      const nextGen = Math.max(this.generation + 1, (this.activeManifest?.generation ?? 0) + 1);
      const wantStats = Boolean(options.includeStats);

      // Stream paths into bounded queues directly without holding full-repo string arrays
      const streamTuples = async function* (): AsyncGenerator<readonly [string, number, number]> {
        try {
          const bufferQueue: string[][] = [];
          let resolveWaiter: (() => void) | null = null;
          let streamDone = false;
          let streamErr: unknown = null;

          const producer = streamWorkspaceRelPathsRgNul(rootPath, {
            batchSize: 512,
            signal: options.signal,
            onBatch: (batch) => {
              bufferQueue.push(batch);
              resolveWaiter?.();
              resolveWaiter = null;
            },
          }).then(
            () => {
              streamDone = true;
              resolveWaiter?.();
              resolveWaiter = null;
            },
            (err) => {
              streamErr = err;
              streamDone = true;
              resolveWaiter?.();
              resolveWaiter = null;
            },
          );

          while (!streamDone || bufferQueue.length > 0) {
            if (bufferQueue.length === 0) {
              await new Promise<void>((r) => {
                resolveWaiter = r;
              });
              continue;
            }
            const batch = bufferQueue.shift()!;
            if (wantStats) {
              for (let i = 0; i < batch.length; i += 64) {
                const sub = batch.slice(i, i + 64);
                const stats = await Promise.all(
                  sub.map((rel) => stat(join(rootPath, rel)).catch(() => null)),
                );
                for (let j = 0; j < sub.length; j += 1) {
                  const st = stats[j];
                  yield [sub[j]!, st ? st.size : 0, st ? Math.floor(st.mtimeMs) : 0] as const;
                }
              }
            } else {
              for (const rel of batch) {
                yield [rel, 0, 0] as const;
              }
            }
          }
          await producer;
          if (streamErr) throw streamErr;
        } catch {
          const fallback = await listWorkspaceRelPathsRg(rootPath, { signal: options.signal });
          for (const rel of fallback.files) {
            yield [rel, 0, 0] as const;
          }
        }
      };

      await this.publishPagesFromTupleStream(streamTuples(), rev.head, nextGen);
    })().finally(() => {
      this.building = null;
    });

    return this.building;
  }

  /**
   * Streams live relative paths cleanly page-by-page without loading full-repo arrays into RAM.
   */
  async *streamLiveRelPaths(): AsyncGenerator<string> {
    const activeGen = this.activeManifest?.generation;
    const pin = activeGen ? await acquireReaderPin(this.baseDir, this.rootKey, activeGen) : null;
    try {
      const pages = this.activeCatalog?.pages ?? [];
      for (const p of pages) {
        const entries = this.loadPageSync(p.pageId);
        if (!entries) continue;
        for (const e of entries) {
          if (this.deletedPaths.has(e.relPath) || this.dirtyOverlay.has(e.relPath)) continue;
          yield e.relPath;
        }
      }
      for (const [rel] of this.dirtyOverlay) {
        if (!this.deletedPaths.has(rel)) yield rel;
      }
    } finally {
      if (pin) await releaseReaderPin(pin);
    }
  }

  getAllLiveRelPaths(): string[] {
    const out: string[] = [];
    const pages = this.activeCatalog?.pages ?? [];
    for (const p of pages) {
      const entries = this.loadPageSync(p.pageId);
      if (!entries) continue;
      for (const e of entries) {
        if (this.deletedPaths.has(e.relPath) || this.dirtyOverlay.has(e.relPath)) continue;
        out.push(e.relPath);
      }
    }
    for (const [rel] of this.dirtyOverlay) {
      if (!this.deletedPaths.has(rel)) out.push(rel);
    }
    return out;
  }

  hasFile(relPath: string): boolean {
    const norm = relPath.replace(/\\/g, "/").replace(/^\.\//, "");
    if (!norm || this.deletedPaths.has(norm)) return false;
    if (this.dirtyOverlay.has(norm)) return true;

    const lowerBase = basename(norm).toLowerCase();
    const bucket = this.loadBasenameBucketSync(fnv1a32(lowerBase) % BASENAME_BUCKETS);
    const candidatePageIds = bucket?.[lowerBase];
    if (!candidatePageIds || candidatePageIds.length === 0) return false;

    const lowerRel = norm.toLowerCase();
    for (const pid of candidatePageIds) {
      const bloom = this.loadPageBloomSync(pid);
      if (bloom && !bloom.mightContainString(lowerRel)) continue;
      const entries = this.loadPageSync(pid);
      if (!entries) continue;
      if (entries.some((e) => e.relPath === norm)) return true;
    }
    return false;
  }

  searchPaths(options: PathQueryOptions): Array<PathIndexEntry & { matchScore: number }> {
    return this.searchPathsPaginated(options).items;
  }

  searchPathsPaginated(options: PathQueryOptions): {
    items: Array<PathIndexEntry & { matchScore: number }>;
    nextCursor: string | null;
    hasMore: boolean;
  } {
    const limit = Math.max(1, Math.min(2000, options.limit ?? 100));
    const rawPattern = (options.pattern ?? "").trim().replace(/\\/g, "/").replace(/^\.\//, "");
    const lowerPat = rawPattern.toLowerCase();
    const isGlob = /[*?{}[\]]/.test(rawPattern);
    const subPrefix = options.subPath
      ? options.subPath.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").toLowerCase()
      : "";
    const extFilter = options.ext
      ? (options.ext.startsWith(".") ? options.ext : `.${options.ext}`).toLowerCase()
      : "";
    const afterCursor = options.cursor ?? "";

    const matchesGlobOrSub = (entry: PathIndexEntry): number => {
      if (subPrefix && !entry.lowerRel.startsWith(`${subPrefix}/`) && entry.lowerRel !== subPrefix) return 0;
      if (extFilter && entry.ext !== extFilter) return 0;
      if (!lowerPat) return 10;
      if (isGlob) {
        const globPat = lowerPat.includes("/") ? lowerPat : `**/${lowerPat}`;
        return minimatch(entry.lowerRel, globPat, { dot: true, nocase: true }) ? 80 : 0;
      }
      if (entry.lowerBase === lowerPat) return 1000;
      if (entry.lowerRel === lowerPat) return 950;
      if (entry.lowerBase.startsWith(lowerPat)) return 500 + (lowerPat.length / Math.max(1, entry.lowerBase.length)) * 80;
      if (entry.lowerBase.includes(lowerPat)) return 250 + (lowerPat.length / Math.max(1, entry.lowerBase.length)) * 40;
      if (entry.lowerRel.includes(lowerPat)) return 100 + (lowerPat.length / Math.max(1, entry.lowerRel.length)) * 30;
      return 0;
    };

    const hits: Array<PathIndexEntry & { matchScore: number }> = [];
    const seenExact = new Set<string>();

    // Fast O(1) basename bucket + Bloom negative-skip pre-check when querying bare basename
    if (!isGlob && lowerPat && !lowerPat.includes("/") && !subPrefix && !extFilter && !afterCursor) {
      const bucket = this.loadBasenameBucketSync(fnv1a32(lowerPat) % BASENAME_BUCKETS);
      const pageIds = bucket?.[lowerPat] ?? [];
      for (const pid of pageIds) {
        const bloom = this.loadPageBloomSync(pid);
        if (bloom && !bloom.mightContainString(lowerPat)) continue;
        const page = this.loadPageSync(pid);
        if (!page) continue;
        for (const e of page) {
          if (e.lowerBase !== lowerPat) continue;
          if (this.deletedPaths.has(e.relPath) || this.dirtyOverlay.has(e.relPath)) continue;
          hits.push({ ...e, matchScore: 1000 });
          seenExact.add(e.relPath);
        }
      }
    }

    for (const e of this.dirtyOverlay.values()) {
      if (afterCursor && e.relPath <= afterCursor) continue;
      const score = matchesGlobOrSub(e);
      if (score > 0 && !seenExact.has(e.relPath)) {
        hits.push({ ...e, matchScore: score + (options.includeTests === false && e.isTest ? -50 : 0) });
        seenExact.add(e.relPath);
      }
    }

    if (hits.length < limit + 1) {
      const pages = this.activeCatalog?.pages ?? [];
      for (const p of pages) {
        const entries = this.loadPageSync(p.pageId);
        if (!entries) continue;
        for (const e of entries) {
          if (afterCursor && e.relPath <= afterCursor) continue;
          if (this.deletedPaths.has(e.relPath) || this.dirtyOverlay.has(e.relPath)) continue;
          if (seenExact.has(e.relPath)) continue;
          const score = matchesGlobOrSub(e);
          if (score > 0) {
            const adjusted = score + (options.includeTests === false && e.isTest ? -25 : 0);
            hits.push({ ...e, matchScore: adjusted });
          }
        }
      }
    }

    hits.sort((a, b) => b.matchScore - a.matchScore || a.relPath.localeCompare(b.relPath));
    const hasMore = hits.length > limit;
    const sliced = hits.slice(0, limit);
    return {
      items: sliced,
      nextCursor: hasMore && sliced.length > 0 ? sliced[sliced.length - 1]!.relPath : null,
      hasMore,
    };
  }

  isIgnoredByWorkspace(relPath: string): boolean {
    try {
      const ig = loadWorkspaceIgnore(this.canonicalRootPath);
      return ig.ignores(relPath);
    } catch {
      return false;
    }
  }
}

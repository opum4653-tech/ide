/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getHeapStatistics } from "node:v8";
import { LRUCache } from "lru-cache";

export const MIB = 1024 * 1024;

/**
 * Global aggregate byte ceiling for all Search Brain-managed caches (excluding external
 * LSP server child processes and in-process TS Compiler / Tree-sitter AST graphs).
 */
export const SEARCH_BRAIN_GLOBAL_CACHE_BYTES = 128 * MIB;
export const FOREGROUND_QUERY_RESERVE_BYTES = 16 * MIB;

export const CACHE_BUDGET_BYTES = {
  pathPages: 32 * MIB,
  trigramMeta: 32 * MIB,
  trigramDir: 16 * MIB,
  bloomFilters: 12 * MIB,
  catalogAndBasename: 16 * MIB,
  scratchBuffers: 8 * MIB,
  queryCandidates: 12 * MIB,
} as const;

export const MAX_PATH_PAGE_ENTRIES = 50_000;
export const MAX_PATH_PAGE_SERIALIZED_BYTES = 8 * MIB;
export const MAX_PATH_PAGE_DECODED_BYTES = 16 * MIB;
export const MAX_SCRATCH_BUFFER_BYTES = 4 * MIB;
export const MAX_CONCURRENT_READERS = 4;
export const MAX_CONCURRENT_INDEX_WORKERS = 2;

export type MemoryPressureLevel = "normal" | "elevated" | "critical";

export interface MemoryPressureSnapshot {
  level: MemoryPressureLevel;
  heapUsedBytes: number;
  heapLimitBytes: number;
  externalBytes: number;
  arrayBuffersBytes: number;
  rssBytes: number;
  managedCacheBytes: number;
  managedCacheLimitBytes: number;
  ioBatchLatencyMs: number;
  recommendedIndexWorkers: number;
  recommendedReadBatchSize: number;
}

export interface ManagedByteCache {
  readonly cacheName: string;
  readonly evictionPriority: number;
  getCurrentBytes(): number;
  evictDownTo(targetBytes: number): number;
  clear(): void;
}

/**
 * Byte-bounded LRU cache backed by official `lru-cache` enforcing per-entry and total byte budgets plus coordinator eviction.
 */
export class ByteBoundedLru<K extends {}, V> implements ManagedByteCache {
  private readonly lru: LRUCache<K, { value: V; bytes: number }>;
  private currentBytes = 0;

  constructor(
    public readonly cacheName: string,
    private maxBytes: number,
    public readonly evictionPriority: number,
    private readonly maxEntryBytes = maxBytes,
    private readonly onEvict?: (key: K, value: V) => void,
  ) {
    this.lru = new LRUCache<K, { value: V; bytes: number }>({
      maxSize: Math.max(1, maxBytes * 2),
      sizeCalculation: (entry) => Math.max(1, entry.bytes),
      dispose: (entry, key) => {
        this.currentBytes = Math.max(0, this.currentBytes - entry.bytes);
        this.onEvict?.(key, entry.value);
      },
    });
    coordinator.register(this);
  }

  getCurrentBytes(): number {
    return this.currentBytes;
  }

  getMaxBytes(): number {
    return this.maxBytes;
  }

  getEntryCount(): number {
    return this.lru.size;
  }

  get(key: K): V | undefined {
    return this.lru.get(key)?.value;
  }

  has(key: K): boolean {
    return this.lru.has(key);
  }

  set(key: K, value: V, rawBytes: number): boolean {
    const bytes = Math.max(0, Math.floor(rawBytes));
    if (bytes > this.maxEntryBytes || bytes > this.maxBytes) {
      return false;
    }

    this.lru.set(key, { value, bytes });
    this.currentBytes += bytes;

    while (this.currentBytes > this.maxBytes && this.lru.size > 0) {
      if (!this.lru.pop()) break;
    }

    coordinator.enforceGlobalCeiling();
    return true;
  }

  delete(key: K): boolean {
    return this.lru.delete(key);
  }

  evictDownTo(targetBytes: number): number {
    const before = this.currentBytes;
    const goal = Math.max(0, targetBytes);
    while (this.currentBytes > goal && this.lru.size > 0) {
      if (!this.lru.pop()) break;
    }
    return Math.max(0, before - this.currentBytes);
  }

  clear(): void {
    this.lru.clear();
    this.currentBytes = 0;
  }

  dispose(): void {
    this.clear();
    coordinator.unregister(this);
  }
}

class SearchMemoryCoordinator {
  private readonly caches = new Set<ManagedByteCache>();
  private globalBudgetBytes = SEARCH_BRAIN_GLOBAL_CACHE_BYTES;

  register(cache: ManagedByteCache): void {
    this.caches.add(cache);
  }

  unregister(cache: ManagedByteCache): void {
    this.caches.delete(cache);
  }

  getTotalManagedBytes(): number {
    let total = 0;
    for (const c of this.caches) total += c.getCurrentBytes();
    return total;
  }

  setGlobalBudgetForTest(bytes: number): void {
    this.globalBudgetBytes = Math.max(1024, Math.floor(bytes));
  }

  resetGlobalBudgetForTest(): void {
    this.globalBudgetBytes = SEARCH_BRAIN_GLOBAL_CACHE_BYTES;
  }

  enforceGlobalCeiling(reserveBytes = 0): number {
    const hardCeiling = Math.max(1024, this.globalBudgetBytes - reserveBytes);
    let total = this.getTotalManagedBytes();
    if (total <= hardCeiling) return 0;

    const ordered = [...this.caches].sort((a, b) => a.evictionPriority - b.evictionPriority);
    let freed = 0;
    for (const cache of ordered) {
      if (total <= hardCeiling) break;
      const cur = cache.getCurrentBytes();
      if (cur <= 0) continue;
      const need = total - hardCeiling;
      const delta = cache.evictDownTo(Math.max(0, cur - need));
      freed += delta;
      total -= delta;
    }
    return freed;
  }

  samplePressure(ioBatchLatencyMs = 0): MemoryPressureSnapshot {
    const mem = process.memoryUsage();
    const heapStats = getHeapStatistics();
    const heapLimit = Math.max(1, heapStats.heap_size_limit);
    const managedBytes = this.getTotalManagedBytes();
    const heapRatio = mem.heapUsed / heapLimit;
    const nonHeapRatio = (mem.external + mem.arrayBuffers) / Math.max(1, this.globalBudgetBytes * 4);
    const cacheRatio = managedBytes / Math.max(1, this.globalBudgetBytes);
    const foregroundHeadroom = this.globalBudgetBytes - FOREGROUND_QUERY_RESERVE_BYTES;

    let level: MemoryPressureLevel = "normal";
    if (
      heapRatio > 0.85 ||
      nonHeapRatio > 1.0 ||
      managedBytes > foregroundHeadroom ||
      ioBatchLatencyMs > 1_200
    ) {
      level = "critical";
    } else if (
      heapRatio > 0.7 ||
      cacheRatio > 0.75 ||
      mem.arrayBuffers > 128 * MIB ||
      ioBatchLatencyMs > 450
    ) {
      level = "elevated";
    }

    if (level !== "normal") {
      this.enforceGlobalCeiling(level === "critical" ? FOREGROUND_QUERY_RESERVE_BYTES : 0);
    }

    return {
      level,
      heapUsedBytes: mem.heapUsed,
      heapLimitBytes: heapLimit,
      externalBytes: mem.external,
      arrayBuffersBytes: mem.arrayBuffers,
      rssBytes: mem.rss,
      managedCacheBytes: this.getTotalManagedBytes(),
      managedCacheLimitBytes: this.globalBudgetBytes,
      ioBatchLatencyMs,
      recommendedIndexWorkers: level === "critical" ? 0 : level === "elevated" ? 1 : MAX_CONCURRENT_INDEX_WORKERS,
      recommendedReadBatchSize: level === "critical" ? 16 : level === "elevated" ? 32 : 64,
    };
  }
}

export const searchMemoryCoordinator = new SearchMemoryCoordinator();
const coordinator = searchMemoryCoordinator;

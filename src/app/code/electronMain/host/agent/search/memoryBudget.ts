/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getHeapStatistics } from "node:v8";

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
 * Byte-bounded LRU cache enforcing per-entry and total byte budgets plus coordinator eviction.
 */
export class ByteBoundedLru<K, V> implements ManagedByteCache {
  private readonly map = new Map<K, { value: V; bytes: number }>();
  private currentBytes = 0;

  constructor(
    public readonly cacheName: string,
    private maxBytes: number,
    public readonly evictionPriority: number,
    private readonly maxEntryBytes = maxBytes,
    private readonly onEvict?: (key: K, value: V) => void,
  ) {
    coordinator.register(this);
  }

  getCurrentBytes(): number {
    return this.currentBytes;
  }

  getMaxBytes(): number {
    return this.maxBytes;
  }

  getEntryCount(): number {
    return this.map.size;
  }

  get(key: K): V | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    // Refresh MRU position
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  has(key: K): boolean {
    return this.map.has(key);
  }

  set(key: K, value: V, rawBytes: number): boolean {
    const bytes = Math.max(0, Math.floor(rawBytes));
    if (bytes > this.maxEntryBytes || bytes > this.maxBytes) {
      return false;
    }

    const existing = this.map.get(key);
    if (existing) {
      this.currentBytes -= existing.bytes;
      this.map.delete(key);
    }

    this.map.set(key, { value, bytes });
    this.currentBytes += bytes;

    while (this.currentBytes > this.maxBytes && this.map.size > 0) {
      this.evictOldest();
    }

    coordinator.enforceGlobalCeiling();
    return true;
  }

  delete(key: K): boolean {
    const existing = this.map.get(key);
    if (!existing) return false;
    this.currentBytes -= existing.bytes;
    this.map.delete(key);
    this.onEvict?.(key, existing.value);
    return true;
  }

  evictDownTo(targetBytes: number): number {
    let freed = 0;
    const goal = Math.max(0, targetBytes);
    while (this.currentBytes > goal && this.map.size > 0) {
      freed += this.evictOldest();
    }
    return freed;
  }

  clear(): void {
    if (this.onEvict) {
      for (const [k, v] of this.map) {
        this.onEvict(k, v.value);
      }
    }
    this.map.clear();
    this.currentBytes = 0;
  }

  dispose(): void {
    this.clear();
    coordinator.unregister(this);
  }

  private evictOldest(): number {
    const oldest = this.map.entries().next().value as [K, { value: V; bytes: number }] | undefined;
    if (!oldest) return 0;
    const [k, v] = oldest;
    this.map.delete(k);
    this.currentBytes -= v.bytes;
    this.onEvict?.(k, v.value);
    return v.bytes;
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

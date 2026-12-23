/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from "node:crypto";
import { existsSync, watch, type FSWatcher } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  CodebaseDiscoveryStore,
  type ArchitectureGraphSlice,
  type CodebaseEdgeInput,
  type CodebaseEdgeKind,
  type CodebaseIndexStore,
  type RankedRepoMapResult,
  type SemanticQueryCoverage,
} from "@app/storage";
import { peekBrainStorage } from "../../../../../../packages/agents/brain/src/runtimeStore";
import { runDiscoveryFrontier } from "../search/discoveryFrontier";
import { resolveCanonicalRootIdentity } from "../search/rootIdentity";
import {
  EMBEDDING_DIMS,
  clearEmbeddingCache,
  computeTextEmbedding,
  getActiveEmbeddingProfile,
  getEmbeddingCacheStats,
  tokenizeSemanticIdentifiers,
} from "./codebaseEmbeddings";
import {
  getTreeSitterLanguage,
  parseCodeFile,
  parseWithTreeSitterGrammar,
  type ParsedCodeFileResult,
  type ParsedSymbolSummary,
} from "./codebaseParser";
import { shouldIndexFilename } from "./treeSitterGrammars";

export {
  EMBEDDING_DIMS,
  clearEmbeddingCache,
  computeTextEmbedding,
  getActiveEmbeddingProfile,
  getEmbeddingCacheStats,
  getTreeSitterLanguage,
  parseCodeFile,
  parseWithTreeSitterGrammar,
  tokenizeSemanticIdentifiers,
  type ParsedCodeFileResult,
  type ParsedSymbolSummary,
};

const MAX_INDEXABLE_FILE_BYTES = 300_000;

const HARD_SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "out",
  "build",
  ".next",
  ".turbo",
  ".cache",
  "coverage",
  "__pycache__",
  "target",
  "vendor",
  ".dev",
  ".app",
  ".ninide",
  ".appTrash",
]);

export interface IndexedRootStats {
  rootKey: string;
  scanned: number;
  indexed: number;
  skippedUnchanged: number;
  deleted: number;
  astParsed: number;
}

export interface ImpactAnalysisReport {
  target: string;
  edges: Array<CodebaseEdgeInput & { rootKey: string }>;
  impactedFiles: string[];
  apiRoutes: string[];
  dbTables: string[];
}

export class CodebaseIndexer {
  private readonly watchers = new Map<string, FSWatcher>();
  private readonly debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(
    private readonly resolveStore: () => CodebaseIndexStore | undefined = () => peekBrainStorage()?.codebase,
    private readonly resolveDiscovery: () => CodebaseDiscoveryStore | undefined = () => peekBrainStorage()?.discovery,
  ) {}

  private getDiscoveryStore(codebaseStore: CodebaseIndexStore): CodebaseDiscoveryStore {
    return this.resolveDiscovery() ?? new CodebaseDiscoveryStore(codebaseStore.driver);
  }

  async indexSingleFile(root: string, relPath: string, force = false): Promise<boolean> {
    const store = this.resolveStore();
    if (!store) return false;
    const identity = resolveCanonicalRootIdentity(root);
    const rootKey = identity.rootKey;
    const discoveryStore = this.getDiscoveryStore(store);
    const normRel = relPath.replace(/\\/g, "/");
    const absPath = join(identity.canonicalRootPath, normRel);
    const info = await stat(absPath).catch(() => null);
    if (!info || !info.isFile()) {
      await store.deleteFile(rootKey, normRel);
      await discoveryStore.upsertDiscoveredFilesBatch({
        rootKey,
        generation: 0,
        files: [{ relPath: normRel, discoveryState: "deleted", searchState: "not_applicable", semanticState: "not_applicable" }],
      });
      return false;
    }

    if (info.size > MAX_INDEXABLE_FILE_BYTES || !shouldIndexFilename(normRel)) {
      await store.deleteFile(rootKey, normRel);
      await discoveryStore.upsertDiscoveredFilesBatch({
        rootKey,
        generation: 0,
        files: [{
          relPath: normRel,
          discoveryState: "discovered",
          searchState: "live_only",
          semanticState: "not_applicable",
          sizeBytes: info.size,
          mtimeMs: Math.floor(info.mtimeMs),
        }],
      });
      return false;
    }

    const existing = store.getFileRecord(rootKey, normRel);
    const mtimeMs = Math.floor(info.mtimeMs);
    if (!force && existing && existing.mtimeMs === mtimeMs && existing.sizeBytes === info.size) {
      return false;
    }

    const body = await readFile(absPath, "utf8").catch(() => "");
    if (!body) return false;
    const sha256 = createHash("sha256").update(body, "utf8").digest("hex");
    if (!force && existing && existing.sha256 === sha256) {
      return false;
    }

    const parsed = await parseCodeFile(rootKey, normRel, body);
    await store.replaceFileIndex({
      rootKey,
      relPath: normRel,
      mtimeMs,
      sizeBytes: info.size,
      sha256,
      language: parsed.language,
      symbols: parsed.symbols,
      chunks: parsed.chunks,
      edges: parsed.edges,
    });
    await discoveryStore.upsertDiscoveredFilesBatch({
      rootKey,
      generation: 0,
      files: [{
        relPath: normRel,
        discoveryState: "discovered",
        searchState: "indexed",
        semanticState: parsed.chunks.length > 0 ? "embedded" : "not_applicable",
        sizeBytes: info.size,
        mtimeMs,
        contentSha256: sha256,
        eligibleChunks: parsed.chunks.length,
        embeddedChunks: parsed.chunks.filter((c) => Boolean(c.vector)).length,
        failedChunks: 0,
      }],
    });
    return true;
  }

  async indexWorkspaceRoot(
    rawRoot: string,
    options: { force?: boolean; watch?: boolean; maxFiles?: number; signal?: AbortSignal } = {},
  ): Promise<IndexedRootStats> {
    const identity = resolveCanonicalRootIdentity(rawRoot);
    const rootKey = identity.rootKey;
    const stats: IndexedRootStats = {
      rootKey,
      scanned: 0,
      indexed: 0,
      skippedUnchanged: 0,
      deleted: 0,
      astParsed: 0,
    };
    const store = this.resolveStore();
    if (!store || !existsSync(identity.canonicalRootPath)) return stats;
    const discoveryStore = this.getDiscoveryStore(store);

    const frontier = await runDiscoveryFrontier(discoveryStore, identity.canonicalRootPath, {
      maxIndexableFileBytes: MAX_INDEXABLE_FILE_BYTES,
      isTextFile: shouldIndexFilename,
      resumeIncomplete: !options.force,
      codebaseStore: store,
      signal: options.signal,
    });
    stats.deleted = frontier.deletedCount;

    // Invalidate stale chunks if embedding model/revision/dims/preprocessing/chunking changed
    await store.invalidateIncompatibleEmbeddings(rootKey, getActiveEmbeddingProfile());

    const preCoverage = discoveryStore.getCoverageSummary({ rootKey });
    stats.scanned = preCoverage.searchCoverage.eligibleSearchFiles;
    if (!options.force) {
      stats.skippedUnchanged = preCoverage.searchCoverage.indexedFiles;
    }

    const BATCH_TX = 64;
    let cursor = "";
    for (;;) {
      if (options.signal?.aborted) break;
      const page = discoveryStore.listFilesNeedingIndexBatch({
        rootKey,
        afterRelPath: cursor,
        limit: 128,
        force: options.force,
      });
      if (page.length === 0) break;

      let pendingBatch: Parameters<typeof store.replaceFileIndexBatch>[0][number][] = [];
      const outcomes: Array<Parameters<typeof discoveryStore.markFileIndexOutcomesBatch>[0]["outcomes"][number]> = [];

      for (const file of page) {
        cursor = file.relPath;
        if (options.signal?.aborted) break;
        const absPath = join(identity.canonicalRootPath, file.relPath);
        const body = await readFile(absPath, "utf8").catch(() => null);
        if (body === null) {
          outcomes.push({ relPath: file.relPath, searchState: "failed", semanticState: "failed", lastAccessError: "READ_FAILED" });
          continue;
        }
        if (body.length === 0) {
          outcomes.push({ relPath: file.relPath, searchState: "live_only", semanticState: "not_applicable" });
          continue;
        }

        const sha256 = createHash("sha256").update(body, "utf8").digest("hex");
        const parsed = await parseCodeFile(rootKey, file.relPath, body);
        if (parsed.symbols.length > 0 || parsed.edges.some((e) => e.edgeKind === "import" || e.edgeKind === "call")) {
          stats.astParsed += 1;
        }
        pendingBatch.push({
          rootKey,
          relPath: file.relPath,
          mtimeMs: file.mtimeMs,
          sizeBytes: file.sizeBytes,
          sha256,
          language: parsed.language,
          symbols: parsed.symbols,
          chunks: parsed.chunks,
          edges: parsed.edges,
        });
        const embeddedCount = parsed.chunks.filter((c) => Boolean(c.vector)).length;
        outcomes.push({
          relPath: file.relPath,
          searchState: "indexed",
          semanticState: parsed.chunks.length === 0 ? "not_applicable" : embeddedCount === parsed.chunks.length ? "embedded" : "partial",
          contentSha256: sha256,
          eligibleChunks: parsed.chunks.length,
          embeddedChunks: embeddedCount,
          failedChunks: 0,
          verificationMethod: "index_hash",
          lastAccessError: null,
        });
        stats.indexed += 1;

        if (pendingBatch.length >= BATCH_TX) {
          await store.replaceFileIndexBatch(pendingBatch);
          pendingBatch = [];
        }
      }

      if (pendingBatch.length > 0) {
        await store.replaceFileIndexBatch(pendingBatch);
      }
      if (outcomes.length > 0) {
        await discoveryStore.markFileIndexOutcomesBatch({ rootKey, outcomes });
      }
      await new Promise<void>((resolveTick) => setImmediate(resolveTick));
    }

    if (options.watch) {
      this.startWatchingRoot(identity.canonicalRootPath);
    }
    return stats;
  }

  async indexWorkspaceRoots(
    roots: readonly string[],
    options: { force?: boolean; watch?: boolean; maxFiles?: number; signal?: AbortSignal } = {},
  ): Promise<IndexedRootStats[]> {
    const seen = new Map<string, string>();
    for (const r of roots) {
      const id = resolveCanonicalRootIdentity(r);
      if (!seen.has(id.rootKey)) seen.set(id.rootKey, id.canonicalRootPath);
    }
    const results: IndexedRootStats[] = [];
    for (const rootPath of seen.values()) {
      results.push(await this.indexWorkspaceRoot(rootPath, options));
    }
    return results;
  }

  startWatchingRoot(rawRoot: string): void {
    const identity = resolveCanonicalRootIdentity(rawRoot);
    const rootKey = identity.rootKey;
    if (this.watchers.has(rootKey) || !existsSync(identity.canonicalRootPath)) return;
    try {
      const watcher = watch(identity.canonicalRootPath, { recursive: true }, (_event, filename) => {
        if (!filename || HARD_SKIP_DIRS.has(filename.split(/[\\/]/)[0] ?? "")) return;
        const normRel = String(filename).replace(/\\/g, "/");
        const key = `${rootKey}:${normRel}`;
        const prev = this.debounceTimers.get(key);
        if (prev) clearTimeout(prev);
        const timer = setTimeout(() => {
          this.debounceTimers.delete(key);
          void this.indexSingleFile(identity.canonicalRootPath, normRel).catch(() => undefined);
        }, 250);
        timer.unref?.();
        this.debounceTimers.set(key, timer);
      });
      watcher.on("error", () => {
        this.stopWatchingRoot(identity.canonicalRootPath);
      });
      this.watchers.set(rootKey, watcher);
    } catch {
      // OS platforms without recursive fs.watch rely on explicit re-index calls
    }
  }

  stopWatchingRoot(rawRoot: string): void {
    const rootKey = resolveCanonicalRootIdentity(rawRoot).rootKey;
    const watcher = this.watchers.get(rootKey);
    if (watcher) {
      try {
        watcher.close();
      } catch {
        // Ignore close errors
      }
      this.watchers.delete(rootKey);
    }
    for (const [key, timer] of this.debounceTimers) {
      if (key.startsWith(`${rootKey}:`)) {
        clearTimeout(timer);
        this.debounceTimers.delete(key);
      }
    }
  }

  disposeWatchers(): void {
    for (const root of [...this.watchers.keys()]) {
      const watcher = this.watchers.get(root);
      if (watcher) {
        try {
          watcher.close();
        } catch {
          // Ignore close errors
        }
        this.watchers.delete(root);
      }
    }
    for (const timer of this.debounceTimers.values()) {
      clearTimeout(timer);
    }
    this.debounceTimers.clear();
  }

  searchHybrid(
    roots: readonly string[],
    query: string,
    limit = 12,
    scopeDir?: string,
  ) {
    return this.searchHybridDetailed(roots, query, { limit, scopeDir }).hits;
  }

  searchHybridDetailed(
    roots: readonly string[],
    query: string,
    options: {
      limit?: number;
      scopeDir?: string;
      smallExactThreshold?: number;
      perQueryBudget?: number;
      continuationCursor?: string | null;
    } = {},
  ): {
    hits: ReturnType<CodebaseIndexStore["searchHybrid"]>;
    coverage: SemanticQueryCoverage;
    lexicalHitsCount: number;
    vectorHitsCount: number;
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
    const store = this.resolveStore();
    if (!store) {
      return { hits: [], coverage: emptyCoverage, lexicalHitsCount: 0, vectorHitsCount: 0 };
    }
    const rootKeys = [...new Set(roots.map((r) => resolveCanonicalRootIdentity(r).rootKey))];
    const expectedProfile = getActiveEmbeddingProfile();
    const queryVector = computeTextEmbedding(query, { modelId: expectedProfile.modelId });
    return store.searchHybridDetailed({
      rootKeys,
      query,
      queryVector,
      expectedProfile,
      scopePrefix: options.scopeDir,
      smallExactThreshold: options.smallExactThreshold,
      perQueryBudget: options.perQueryBudget,
      continuationCursor: options.continuationCursor,
      limit: options.limit ?? 12,
    });
  }

  analyzeImpact(
    roots: readonly string[],
    options: { target?: string; fromFile?: string; edgeKinds?: readonly CodebaseEdgeKind[]; limit?: number },
  ): ImpactAnalysisReport {
    const store = this.resolveStore();
    const target = (options.target ?? options.fromFile ?? "").trim();
    if (!store || !target) {
      return { target, edges: [], impactedFiles: [], apiRoutes: [], dbTables: [] };
    }
    const rootKeys = [...new Set(roots.map((r) => resolveCanonicalRootIdentity(r).rootKey))];
    const edges = store.findImpactEdges({
      rootKeys,
      ...(options.target ? { targetPattern: options.target } : {}),
      ...(options.fromFile ? { fromFile: options.fromFile.replace(/\\/g, "/") } : {}),
      ...(options.edgeKinds ? { edgeKinds: options.edgeKinds } : {}),
      limit: options.limit ?? 80,
    });
    const impactedFiles = [...new Set(edges.map((e) => e.fromFile))].sort();
    const apiRoutes = [...new Set(edges.filter((e) => e.edgeKind === "api_route").map((e) => e.toTarget))];
    const dbTables = [...new Set(edges.filter((e) => e.edgeKind === "db_table").map((e) => e.toTarget))];
    return { target, edges, impactedFiles, apiRoutes, dbTables };
  }

  buildRankedRepoMap(rawRoot: string, maxFiles = 40): RankedRepoMapResult | null {
    const store = this.resolveStore();
    if (!store) return null;
    const rootKey = resolveCanonicalRootIdentity(rawRoot).rootKey;
    return store.buildRankedRepoMap(rootKey, maxFiles);
  }

  exportArchitectureGraphSlice(
    rawRoot: string,
    options?: { seedFiles?: readonly string[]; maxHops?: number; maxNodes?: number; maxEdges?: number },
  ): ArchitectureGraphSlice {
    const store = this.resolveStore();
    const rootKey = resolveCanonicalRootIdentity(rawRoot).rootKey;
    if (!store) return { rootKey, nodes: [], edges: [], truncated: false };
    return store.exportArchitectureGraphSlice(rootKey, options);
  }
}

let sharedIndexer: CodebaseIndexer | null = null;

export function getCodebaseIndexer(): CodebaseIndexer {
  if (!sharedIndexer) {
    sharedIndexer = new CodebaseIndexer();
  }
  return sharedIndexer;
}

export function resetCodebaseIndexerForTests(): void {
  sharedIndexer?.disposeWatchers();
  sharedIndexer = null;
}

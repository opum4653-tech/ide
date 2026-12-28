/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join, resolve } from "node:path";
import { LRUCache } from "lru-cache";
import { getAgentHostDeps } from "../../common/contracts/hostDeps";
import { buildRepoMapInWorker } from "../../../files/node/computeWorkerHost";
import { peekBrainStorage } from "../brain/runtimeStore";
import { resolveCanonicalRootIdentity } from "../search/rootIdentity";
import { getCodebaseIndexer, type ImpactAnalysisReport } from "./codebaseIndexer";

export interface SymbolEntry {
  file: string;
  name: string;
  kind: string;
  line: number;
  signature: string;
  rank: number;
}

export interface RepoMapFileSummary {
  file: string;
  rank: number;
  symbols: SymbolEntry[];
}

export interface RepoMapBuildOptions {
  maxWalkFiles?: number;
  fast?: boolean;
  deadlineMs?: number;
}

const REPOMAP_CACHE_TTL_MS = 20_000;
const repoMapCache = new LRUCache<string, { files: RepoMapFileSummary[]; summaryText: string }>({
  max: 16,
  ttl: REPOMAP_CACHE_TTL_MS,
});
const inFlightRepoMaps = new Map<string, Promise<{ files: RepoMapFileSummary[]; summaryText: string }>>();

export async function buildWorkspaceRepoMap(
  rawCwd: string,
  maxFiles = 40,
  options: RepoMapBuildOptions = {},
): Promise<{ files: RepoMapFileSummary[]; summaryText: string }> {
  const root = resolve(rawCwd);
  const maxWalkFiles = Math.max(20, Math.min(1500, options.maxWalkFiles ?? 900));
  const fast = Boolean(options.fast);
  const deadlineMs = Math.max(300, options.deadlineMs ?? (fast ? 1_200 : 3_500));
  const cacheKey = `${root}:${fast ? "fast" : "ast"}:${maxWalkFiles}:${maxFiles}`;

  const cached = repoMapCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const indexedSummary = getCodebaseIndexer().buildRankedRepoMap(root, maxFiles);
  if (indexedSummary && indexedSummary.files.length > 0) {
    repoMapCache.set(cacheKey, indexedSummary);
    return indexedSummary;
  }

  // Trigger non-blocking background indexing into SQLite when DB has no rows yet
  const store = peekBrainStorage()?.codebase;
  if (store && !store.hasIndexedFiles(resolveCanonicalRootIdentity(root).rootKey)) {
    void getCodebaseIndexer().indexWorkspaceRoot(root, { watch: true }).catch(() => undefined);
  }

  const existingPromise = inFlightRepoMaps.get(cacheKey);
  if (existingPromise) {
    return existingPromise;
  }

  const buildPromise = (async () => {
    const spanId = getAgentHostDeps().diagnostics?.beginSpan("repomap.build", { detail: `${root} (worker, fast=${fast})` }) ?? "";
    try {
      const result = await buildRepoMapInWorker({
        root,
        maxWalkFiles,
        maxFiles: Math.max(1, maxFiles),
        deadlineMs,
        fast,
        tsAnchors: [join(root, "package.json"), join(process.cwd(), "package.json")],
      });
      repoMapCache.set(cacheKey, result);
      getAgentHostDeps().diagnostics?.endSpan(spanId, { warnThresholdMs: 2_500, category: "freeze" });
      return result;
    } catch (error) {
      getAgentHostDeps().diagnostics?.endSpan(spanId, { error, category: "freeze" });
      throw error;
    } finally {
      inFlightRepoMaps.delete(cacheKey);
    }
  })();

  inFlightRepoMaps.set(cacheKey, buildPromise);
  return buildPromise;
}

export async function queryWorkspaceSymbols(
  cwd: string,
  query = "",
  limit = 100,
): Promise<SymbolEntry[]> {
  const { files } = await buildWorkspaceRepoMap(cwd, 400, { fast: true, maxWalkFiles: 500, deadlineMs: 1_800 });
  const q = query.trim().toLowerCase();
  const out: SymbolEntry[] = [];
  for (const f of files) {
    for (const s of f.symbols) {
      if (!q || s.name.toLowerCase().includes(q) || s.file.toLowerCase().includes(q)) {
        out.push(s);
        if (out.length >= limit) return out;
      }
    }
  }
  return out;
}

export async function queryWorkspaceImpact(
  cwd: string,
  options: { target?: string; fromFile?: string; extraRoots?: readonly string[]; limit?: number },
): Promise<ImpactAnalysisReport> {
  const roots = [cwd, ...(options.extraRoots ?? [])].map((r) => resolve(r));
  const store = peekBrainStorage()?.codebase;
  const indexer = getCodebaseIndexer();
  if (store) {
    for (const root of roots) {
      const rootKey = resolveCanonicalRootIdentity(root).rootKey;
      if (!store.hasIndexedFiles(rootKey)) {
        await indexer.indexWorkspaceRoot(root, { watch: true }).catch(() => undefined);
      }
    }
  }
  return indexer.analyzeImpact(roots, {
    target: options.target,
    fromFile: options.fromFile,
    limit: options.limit,
  });
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isAbsolute, join, relative, resolve } from "node:path";

import { wrapIpcHandler } from "./wrap";
import { optionalFiniteInteger, optionalString, recordValue, requiredString } from "./validation";
import { beginDiagnosticSpan, endDiagnosticSpan } from "../diagnostics/flightRecorder";
import { peekBrainStorage } from "../host/agent/brain/runtimeStore";
import { getCodebaseIndexer, type ImpactAnalysisReport } from "../host/agent/context/codebaseIndexer";
import { resolveCanonicalRootIdentity } from "../host/agent/search/rootIdentity";
import { buildRepoMapInWorker } from "../worker/computeWorkerHost";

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
const repoMapCache = new Map<string, { at: number; result: { files: RepoMapFileSummary[]; summaryText: string } }>();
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
  if (cached && Date.now() - cached.at < REPOMAP_CACHE_TTL_MS) {
    return cached.result;
  }

  const indexedSummary = getCodebaseIndexer().buildRankedRepoMap(root, maxFiles);
  if (indexedSummary && indexedSummary.files.length > 0) {
    repoMapCache.set(cacheKey, { at: Date.now(), result: indexedSummary });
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
    const spanId = beginDiagnosticSpan("repomap.build", { detail: `${root} (worker, fast=${fast})` });
    try {
      const result = await buildRepoMapInWorker({
        root,
        maxWalkFiles,
        maxFiles: Math.max(1, maxFiles),
        deadlineMs,
        fast,
        tsAnchors: [join(root, "package.json"), join(process.cwd(), "package.json")],
      });
      repoMapCache.set(cacheKey, { at: Date.now(), result });
      if (repoMapCache.size > 16) {
        const oldestKey = repoMapCache.keys().next().value;
        if (oldestKey) repoMapCache.delete(oldestKey);
      }
      endDiagnosticSpan(spanId, { warnThresholdMs: 2_500, category: "freeze" });
      return result;
    } catch (error) {
      endDiagnosticSpan(spanId, { error, category: "freeze" });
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

export function registerRepoMapIpc(options: {
  getTrustedRoot: () => string | null;
  isTrustedCwd: (cwd: string) => Promise<boolean>;
}): void {
  const assertTrusted = async (cwd: string) => {
    if (!isAbsolute(cwd)) throw new Error("repomap: cwd must be an absolute path");
    const root = options.getTrustedRoot();
    const contained = root
      ? (() => {
          const rel = relative(root, cwd);
          return !rel.startsWith("..") && !isAbsolute(rel);
        })()
      : false;
    if (!contained && !(await options.isTrustedCwd(cwd))) {
      throw new Error(`repomap: cwd is not a trusted workspace: ${cwd}`);
    }
  };

  wrapIpcHandler("repomap:summary", async (_e, args: unknown) => {
    const input = recordValue(args ?? {}, "repomap:summary payload");
    const cwd = requiredString(input.cwd, "cwd");
    const maxFiles = optionalFiniteInteger(input.maxFiles, "maxFiles", 40, 1, 200);
    await assertTrusted(cwd);
    return buildWorkspaceRepoMap(cwd, maxFiles);
  });

  wrapIpcHandler("repomap:symbols", async (_e, args: unknown) => {
    const input = recordValue(args ?? {}, "repomap:symbols payload");
    const cwd = requiredString(input.cwd, "cwd");
    const query = optionalString(input.query, "query") ?? "";
    const limit = optionalFiniteInteger(input.limit, "limit", 120, 1, 400);
    await assertTrusted(cwd);
    return { symbols: await queryWorkspaceSymbols(cwd, query, limit) };
  });

  wrapIpcHandler("repomap:impact", async (_e, args: unknown) => {
    const input = recordValue(args ?? {}, "repomap:impact payload");
    const cwd = requiredString(input.cwd, "cwd");
    const target = optionalString(input.target, "target");
    const fromFile = optionalString(input.fromFile, "fromFile");
    const limit = optionalFiniteInteger(input.limit, "limit", 60, 1, 200);
    await assertTrusted(cwd);
    return queryWorkspaceImpact(cwd, { target, fromFile, limit });
  });
}

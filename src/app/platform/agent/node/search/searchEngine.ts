/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, watch, type FSWatcher } from "node:fs";
import { stat } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { peekBrainStorage } from "../brain/runtimeStore";
import { getCodebaseIndexer } from "../context/codebaseIndexer";
import { isWithinRoot } from "../tools/fs/workspace/paths";
import { classifySearchIntent, generateAdaptiveQueries } from "./intentClassifier";
import { RepositoryPathIndex } from "./pathIndex";
import { verifySearchHitsOnDisk } from "./resultVerifier";
import { HARD_SKIP_DIRS, listWorkspaceRelPathsRg, runRipgrepContentSearch } from "./ripgrepAdapter";
import { resolveCanonicalRootIdentity } from "./rootIdentity";
import { fuseAndRankSearchHits, planSearchExecution } from "./searchPlanner";
import { ShardedTrigramIndex, type TrigramSearchMetrics } from "./trigramIndex";
import type {
  IndexCoverage,
  PathIndexEntry,
  SearchExecutionResult,
  SearchHit,
  SearchMethod,
  SemanticRetrievalCoverage,
  TrigramSearchOptions,
} from "./types";

interface WorkspaceSearchState {
  rootKey: string;
  canonicalRootPath: string;
  pathIndex: RepositoryPathIndex;
  trigramIndex: ShardedTrigramIndex;
  watcher: FSWatcher | null;
  watcherOverflowed: boolean;
}

export interface AdaptiveSearchRequest {
  cwd: string;
  query: string;
  queries?: readonly string[];
  pattern?: string;
  paths?: readonly string[];
  maxResults?: number;
  verifyOnDisk?: boolean;
  includeTests?: boolean;
  signal?: AbortSignal;
}

export class UnifiedSearchEngine {
  private readonly workspaces = new Map<string, WorkspaceSearchState>();

  getOrCreateWorkspace(rawRoot: string, customCacheDir?: string): WorkspaceSearchState {
    const identity = resolveCanonicalRootIdentity(rawRoot);
    const rootKey = identity.rootKey;
    const existing = this.workspaces.get(rootKey);
    if (existing) return existing;

    const pathIndex = new RepositoryPathIndex(identity.canonicalRootPath, customCacheDir);
    const trigramIndex = new ShardedTrigramIndex(
      identity.canonicalRootPath,
      pathIndex,
      customCacheDir ? join(customCacheDir, "trigrams") : undefined,
    );
    const entry: WorkspaceSearchState = {
      rootKey,
      canonicalRootPath: identity.canonicalRootPath,
      pathIndex,
      trigramIndex,
      watcher: null,
      watcherOverflowed: false,
    };
    this.workspaces.set(rootKey, entry);
    return entry;
  }

  /**
   * Starts non-blocking background indexing (Path Index + Trigram Shards + fs.watch).
   * Safe to call on project open; never blocks interactive queries.
   */
  startBackgroundIndexing(rawRoot: string, customCacheDir?: string): Promise<void> {
    const ws = this.getOrCreateWorkspace(rawRoot, customCacheDir);
    this.ensureWatching(ws);
    return ws.trigramIndex.startBackgroundIndexing();
  }

  ensureWatching(ws: WorkspaceSearchState): void {
    if (ws.watcher || !existsSync(ws.canonicalRootPath)) return;
    try {
      const watcher = watch(ws.canonicalRootPath, { recursive: true }, (eventType, filename) => {
        if (!filename) {
          ws.watcherOverflowed = true;
          return;
        }
        const normRel = String(filename).replace(/\\/g, "/").replace(/^\.\//, "");
        const topDir = normRel.split("/")[0] ?? "";
        if (!normRel || HARD_SKIP_DIRS.has(topDir) || topDir === ".dev") return;

        const abs = join(ws.canonicalRootPath, normRel);
        void stat(abs)
          .then((st) => {
            if (st.isFile()) {
              ws.pathIndex.upsertLiveFile(normRel, st.size, Math.floor(st.mtimeMs));
              ws.trigramIndex.notifyFileChanged(normRel);
            }
          })
          .catch(() => {
            if (eventType === "rename" || !existsSync(abs)) {
              ws.pathIndex.deleteLiveFile(normRel);
              ws.trigramIndex.notifyFileDeleted(normRel);
            }
          });
      });
      watcher.on("error", () => {
        ws.watcherOverflowed = true;
        this.stopWatching(ws.rootKey);
      });
      ws.watcher = watcher;
    } catch {
      ws.watcherOverflowed = true;
    }
  }

  /**
   * Immediately updates the live overlay when Ninsor writes/edits/deletes a file,
   * guaranteeing zero search staleness even if OS watcher delivery lags.
   */
  notifyFileMutated(rawRoot: string, rawFilePath: string, deleted = false): void {
    const identity = resolveCanonicalRootIdentity(rawRoot);
    const ws = this.workspaces.get(identity.rootKey);
    if (!ws) return;
    const abs = resolve(ws.canonicalRootPath, rawFilePath);
    if (!isWithinRoot(ws.canonicalRootPath, abs)) return;
    const rel = abs.slice(ws.canonicalRootPath.length).replace(/^[\\/]+/, "").replace(/\\/g, "/");
    if (!rel) return;

    if (deleted || !existsSync(abs)) {
      ws.pathIndex.deleteLiveFile(rel);
      ws.trigramIndex.notifyFileDeleted(rel);
    } else {
      ws.pathIndex.upsertLiveFile(rel, 0, Date.now());
      ws.trigramIndex.notifyFileChanged(rel);
    }
  }

  stopWatching(rawRoot: string): void {
    const key = resolveCanonicalRootIdentity(rawRoot).rootKey;
    const ws = this.workspaces.get(key) ?? this.workspaces.get(resolve(rawRoot));
    if (!ws?.watcher) return;
    try {
      ws.watcher.close();
    } catch {
      // Ignore close failures
    }
    ws.watcher = null;
  }

  disposeAll(): void {
    for (const root of [...this.workspaces.keys()]) {
      this.stopWatching(root);
      const ws = this.workspaces.get(root);
      ws?.trigramIndex.dispose();
      ws?.pathIndex.dispose();
    }
    this.workspaces.clear();
  }

  getCoverage(rawRoot: string): IndexCoverage {
    const ws = this.getOrCreateWorkspace(rawRoot);
    return ws.trigramIndex.getCoverage();
  }

  async findFiles(
    rawRoot: string,
    options: {
      pattern?: string;
      subPath?: string;
      externalPath?: string;
      allowOutsideRoot?: boolean;
      ext?: string;
      limit?: number;
      signal?: AbortSignal;
    },
  ): Promise<{ files: PathIndexEntry[]; coverage: IndexCoverage; durationMs: number }> {
    const start = performance.now();
    const limit = Math.max(1, Math.min(2000, options.limit ?? 1000));
    if (options.externalPath && options.allowOutsideRoot) {
      const target = resolve(options.externalPath);
      const st = await stat(target).catch(() => null);
      if (!st) {
        return {
          files: [],
          coverage: this.getCoverage(rawRoot),
          durationMs: performance.now() - start,
        };
      }
      const searchBase = st.isDirectory() ? target : dirname(target);
      const listed = await listWorkspaceRelPathsRg(searchBase, {
        maxFiles: Math.max(limit * 4, 2000),
        signal: options.signal,
      });
      const pat = (options.pattern ?? "").trim();
      const patRegex =
        pat && (pat.includes("*") || pat.includes("?"))
          ? new RegExp(
              `^${pat.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, ".*").replace(/\*/g, "[^/]*").replace(/\?/g, ".")}$`,
              "i",
            )
          : null;
      const needle = pat.toLowerCase();
      const baseNorm = searchBase.replace(/\\/g, "/").replace(/\/+$/, "");
      const matched: PathIndexEntry[] = [];
      let idx = 0;
      for (const rel of listed.files) {
        if (!st.isDirectory()) {
          const singleAbs = resolve(searchBase, rel).replace(/\\/g, "/");
          if (singleAbs.toLowerCase() !== target.replace(/\\/g, "/").toLowerCase()) continue;
        }
        const normRel = rel.replace(/\\/g, "/");
        const baseName = normRel.slice(normRel.lastIndexOf("/") + 1);
        const ok = !pat
          ? true
          : patRegex
            ? patRegex.test(normRel) || (!pat.includes("/") && patRegex.test(baseName))
            : normRel.toLowerCase().includes(needle);
        if (!ok) continue;
        const fullDisplay = `${baseNorm}/${normRel}`;
        matched.push({
          id: idx++,
          relPath: fullDisplay,
          lowerRel: fullDisplay.toLowerCase(),
          baseName,
          lowerBase: baseName.toLowerCase(),
          dirPath: baseNorm,
          ext: baseName.includes(".") ? baseName.slice(baseName.lastIndexOf(".")).toLowerCase() : "",
          sizeBytes: 0,
          mtimeMs: 0,
          isTest: false,
          isConfig: false,
          generation: 0,
        });
        if (matched.length >= limit) break;
      }
      return {
        files: matched,
        coverage: { ...this.getCoverage(rawRoot), usedLiveFallback: true },
        durationMs: performance.now() - start,
      };
    }

    const ws = this.getOrCreateWorkspace(rawRoot);
    await ws.pathIndex.ensureBuilt({ signal: options.signal });
    if (ws.watcherOverflowed) {
      await ws.trigramIndex.reconcileWithGit().catch(() => undefined);
      ws.watcherOverflowed = false;
    }
    const entries = ws.pathIndex.searchPaths({
      pattern: options.pattern,
      subPath: options.subPath,
      ext: options.ext,
      limit,
    });
    return {
      files: entries,
      coverage: ws.trigramIndex.getCoverage(),
      durationMs: performance.now() - start,
    };
  }

  async grep(
    rawRoot: string,
    options: TrigramSearchOptions & { allowOutsideRoot?: boolean; externalPath?: string },
  ): Promise<TrigramSearchMetrics> {
    if (options.externalPath && options.allowOutsideRoot) {
      const start = performance.now();
      const target = resolve(options.externalPath);
      const st = await stat(target).catch(() => null);
      const cov = this.getCoverage(rawRoot);
      if (!st) {
        return {
          matches: [],
          truncated: false,
          coverage: { ...cov, usedLiveFallback: true },
          shardsQueried: 0,
          bloomSkippedShards: 0,
          candidateFiles: 0,
          dirtyFilesSearched: 0,
          usedLiveFallback: true,
          elapsedMs: performance.now() - start,
        };
      }
      const searchRoot = st.isDirectory() ? target : dirname(target);
      const subFile = st.isDirectory() ? undefined : relative(searchRoot, target);
      const live = await runRipgrepContentSearch(searchRoot, {
        pattern: options.pattern,
        literal: options.literal,
        ignoreCase: options.ignoreCase,
        glob: options.glob,
        subPath: subFile,
        allowOutsideRoot: true,
        contextLines: options.contextLines,
        maxMatches: options.maxMatches,
        signal: options.signal,
      });
      const prefix = searchRoot.replace(/\\/g, "/").replace(/\/+$/, "");
      return {
        matches: live.matches.map((m) => ({
          ...m,
          file: isWithinRoot(rawRoot, resolve(searchRoot, m.file))
            ? m.file
            : m.file.includes(":/") || m.file.startsWith("/")
              ? m.file
              : `${prefix}/${m.file}`,
        })),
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

    const ws = this.getOrCreateWorkspace(rawRoot);
    if (!ws.trigramIndex.getCoverage().indexedFiles) {
      await ws.trigramIndex.loadFromDisk();
    }
    if (ws.watcherOverflowed) {
      await ws.trigramIndex.reconcileWithGit().catch(() => undefined);
      ws.watcherOverflowed = false;
    }
    this.ensureWatching(ws);
    return ws.trigramIndex.search(options);
  }

  /**
   * Executes the full 9-stage Search Brain adaptive pipeline across Path, Trigram, Symbol, Semantic,
   * Knowledge Graph, and Dependency Graph indexes with disk verification and early stopping.
   */
  async searchBrain(req: AdaptiveSearchRequest): Promise<SearchExecutionResult> {
    const startedAt = performance.now();
    const identity = resolveCanonicalRootIdentity(req.cwd);
    const rootKey = identity.rootKey;
    const canonicalRootPath = identity.canonicalRootPath;
    const maxResults = Math.max(1, Math.min(80, req.maxResults ?? 25));
    const scopeDirs = (req.paths ?? []).map((p) => p.trim()).filter(Boolean);
    for (const dir of scopeDirs) {
      const resolvedScope = resolve(canonicalRootPath, dir);
      if (!isWithinRoot(canonicalRootPath, resolvedScope)) {
        throw new Error(`Search path escapes workspace root: ${dir}`);
      }
    }

    const ws = this.getOrCreateWorkspace(canonicalRootPath);
    this.ensureWatching(ws);
    await Promise.all([
      ws.pathIndex.ensureBuilt({ signal: req.signal }),
      ws.trigramIndex.loadFromDisk().catch(() => false),
    ]);
    if (ws.watcherOverflowed) {
      await ws.trigramIndex.reconcileWithGit().catch(() => undefined);
      ws.watcherOverflowed = false;
    }

    const storage = peekBrainStorage();
    const codebaseStore = storage?.codebase;
    const knowledgeStore = storage?.knowledge;

    const combinedRawQuery = [req.query, ...(req.queries ?? [])].map((q) => q.trim()).filter(Boolean).join(" ");
    const classified = classifySearchIntent(combinedRawQuery, req.pattern);
    const generatedQueries = generateAdaptiveQueries(combinedRawQuery, classified);
    const initialCov = ws.trigramIndex.getCoverage();

    const plan = planSearchExecution({
      rawQuery: req.query,
      classified,
      generatedQueries,
      coverage: initialCov,
      explicitPattern: req.pattern,
      scopeDirs,
      hasCodebaseStore: Boolean(codebaseStore),
      hasKnowledgeStore: Boolean(knowledgeStore),
    });

    const rankedLists: Array<{ method: SearchMethod; hits: SearchHit[] }> = [];
    const collectedSymbols: SearchExecutionResult["symbols"] = [];
    const collectedDeps: SearchExecutionResult["dependencies"] = [];
    let usedLiveFallback = initialCov.usedLiveFallback;
    let semanticRetrievalCoverage: SemanticRetrievalCoverage | undefined;

    const runRound = async (methods: readonly SearchMethod[], patterns: readonly string[], queryAngles: readonly string[]) => {
      const tasks: Promise<void>[] = [];

      // 1. Path Index search
      if (methods.includes("path_index")) {
        tasks.push(
          Promise.resolve().then(() => {
            const pathHits: SearchHit[] = [];
            const targets = [...new Set([...classified.fileHints, ...classified.expandedTerms.slice(0, 4)])];
            const subFilters = scopeDirs.length > 0 ? scopeDirs : [undefined];
            for (const sub of subFilters) {
              for (const t of targets) {
                const found = ws.pathIndex.searchPaths({
                  pattern: t,
                  subPath: sub,
                  limit: 12,
                  includeTests: req.includeTests ?? classified.wantsTests,
                });
                for (const f of found) {
                  pathHits.push({
                    file: f.relPath,
                    line: 1,
                    endLine: 1,
                    snippet: "",
                    method: "path_index",
                    matchType: "file_match",
                    freshness: "indexed",
                    confidence: Math.min(0.95, f.matchScore / 1000),
                    score: f.matchScore / 1000,
                  });
                }
              }
            }
            if (pathHits.length > 0) rankedLists.push({ method: "path_index", hits: pathHits });
          }),
        );
      }

      // 2. Multi-language Symbol Index (FTS5 + exact prefix)
      if (methods.includes("symbol_index") && codebaseStore) {
        tasks.push(
          Promise.resolve().then(() => {
            const symHits: SearchHit[] = [];
            const symQueries = [...new Set([...classified.exactIdentifiers, ...queryAngles.slice(0, 4)])];
            for (const sq of symQueries) {
              const rows = codebaseStore.searchSymbols({ rootKeys: [rootKey], query: sq, limit: 20 });
              for (const row of rows) {
                collectedSymbols.push({
                  name: row.name,
                  kind: row.kind,
                  file: row.relPath,
                  line: row.startLine,
                  endLine: row.endLine,
                  signature: row.signature,
                });
                symHits.push({
                  file: row.relPath,
                  line: row.startLine,
                  endLine: row.endLine,
                  snippet: row.signature,
                  method: "symbol_index",
                  matchType: "definition",
                  symbol: row.name,
                  symbolKind: row.kind,
                  freshness: "indexed",
                  confidence: Math.min(1, row.score / 10),
                  score: row.score,
                });
              }
            }
            if (symHits.length > 0) rankedLists.push({ method: "symbol_index", hits: symHits });
          }),
        );
      }

      // 3. Trigram / Ripgrep exact or pattern content search
      if (methods.includes("trigram_index") || methods.includes("ripgrep_live")) {
        const subFilters = scopeDirs.length > 0 ? scopeDirs : [undefined];
        const grepPatterns = patterns.length > 0
          ? patterns.slice(0, 3)
          : classified.expandedTerms.length > 0
            ? [classified.expandedTerms.slice(0, 5).join("|")]
            : [req.query];

        for (const sub of subFilters) {
          for (const pat of grepPatterns) {
            const isLit = Boolean(req.pattern ? false : !pat.includes("|"));
            const forceLive = methods.includes("ripgrep_live") && !methods.includes("trigram_index");
            tasks.push(
              (forceLive
                ? runRipgrepContentSearch(canonicalRootPath, {
                    pattern: pat,
                    literal: isLit,
                    ignoreCase: !classified.exactIdentifiers.includes(pat),
                    subPath: sub,
                    maxMatches: maxResults * 2,
                    signal: req.signal,
                  }).then((r) => ({ matches: r.matches, usedLiveFallback: true }))
                : ws.trigramIndex.search({
                    pattern: pat,
                    literal: isLit,
                    ignoreCase: !classified.exactIdentifiers.includes(pat),
                    subPath: sub,
                    maxMatches: maxResults * 2,
                    signal: req.signal,
                  })
              )
                .then((res) => {
                  if (res.usedLiveFallback) usedLiveFallback = true;
                  const lineHits: SearchHit[] = res.matches
                    .filter((m) => !m.isContext)
                    .map((m) => ({
                      file: m.file,
                      line: m.line,
                      endLine: m.line,
                      snippet: m.text.trim(),
                      method: res.usedLiveFallback ? "ripgrep_live" : "trigram_index",
                      matchType: /\b(?:export\s+|function\s+|class\s+|interface\s+|def\s+|fn\s+|func\s+)/.test(m.text)
                        ? "definition"
                        : "implementation",
                      freshness: "verified_disk",
                      confidence: 0.92,
                      score: 1,
                    }));
                  if (lineHits.length > 0) {
                    rankedLists.push({
                      method: res.usedLiveFallback ? "ripgrep_live" : "trigram_index",
                      hits: lineHits,
                    });
                  }
                })
                .catch(() => undefined),
            );
          }
        }
      }

      // 4. Hybrid Chunk Semantic + BM25 Index (reuses CodebaseIndexer)
      if (methods.includes("hybrid_semantic") && codebaseStore) {
        tasks.push(
          Promise.resolve().then(() => {
            const indexer = getCodebaseIndexer();
            const detailed = indexer.searchHybridDetailed([rootKey], queryAngles[0] ?? req.query, {
              limit: 15,
              scopeDir: scopeDirs[0],
            });
            semanticRetrievalCoverage = detailed.coverage;
            const chunkHits = detailed.hits;
            if (chunkHits.length > 0) {
              rankedLists.push({
                method: "hybrid_semantic",
                hits: chunkHits.map((c) => ({
                  file: c.relPath,
                  line: c.startLine,
                  endLine: c.endLine,
                  snippet: c.content.split(/\r?\n/)[0]?.trim().slice(0, 220) ?? "",
                  method: "hybrid_semantic",
                  matchType: "semantic_candidate",
                  symbol: c.symbolName || undefined,
                  freshness: "indexed",
                  confidence: Math.min(0.85, c.score * 15),
                  score: c.score,
                })),
              });
            }
          }),
        );
      }

      // 5. Dependency & Edge Graph
      if (methods.includes("dependency_graph") && codebaseStore) {
        tasks.push(
          Promise.resolve().then(() => {
            const depTargets = [...new Set([...classified.exactIdentifiers, ...classified.routeHints, ...classified.expandedTerms.slice(0, 2)])];
            const depHits: SearchHit[] = [];
            for (const target of depTargets.slice(0, 3)) {
              const edges = codebaseStore.findImpactEdges({ rootKeys: [rootKey], targetPattern: target, limit: 20 });
              for (const edge of edges) {
                collectedDeps.push({
                  fromFile: edge.fromFile,
                  fromSymbol: edge.fromSymbol ?? "",
                  edgeKind: edge.edgeKind,
                  toTarget: edge.toTarget,
                  line: edge.line,
                });
                depHits.push({
                  file: edge.fromFile,
                  line: edge.line,
                  endLine: edge.line,
                  snippet: `${edge.edgeKind} -> ${edge.toTarget}`,
                  method: "dependency_graph",
                  matchType: edge.edgeKind === "call" || edge.edgeKind === "import" ? "reference" : "dependency_edge",
                  symbol: edge.fromSymbol || undefined,
                  freshness: "indexed",
                  confidence: 0.8,
                  score: 0.8,
                });
              }
            }
            if (depHits.length > 0) rankedLists.push({ method: "dependency_graph", hits: depHits });
          }),
        );
      }

      await Promise.all(tasks);
    };

    // Round 1 — Execute minimum sufficient strategies concurrently
    await runRound(plan.methodsSelected, plan.literalPatterns, generatedQueries);

    let fusedHits = fuseAndRankSearchHits(rankedLists, {
      wantsTests: req.includeTests ?? classified.wantsTests,
      maxResults,
    });

    // Round 2 — Adaptive expansion if evidence is weak / empty (e.g. only comments/semantic or no hits)
    let stoppedReason: SearchExecutionResult["stoppedReason"] = "sufficient_evidence";
    const strongImplCount = fusedHits.filter(
      (h) => h.matchType === "definition" || h.matchType === "implementation" || h.matchType === "exact_match",
    ).length;

    if (strongImplCount === 0 && classified.intent !== "exact_text" && !req.signal?.aborted && generatedQueries.length > 0) {
      usedLiveFallback = true;
      const broadenPatterns = classified.expandedTerms
        .filter((t) => t.length >= 4)
        .slice(0, 8);
      if (broadenPatterns.length > 0) {
        const broadRegex = broadenPatterns.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
        await runRound(["ripgrep_live", "path_index"], [broadRegex], generatedQueries);
        fusedHits = fuseAndRankSearchHits(rankedLists, {
          wantsTests: req.includeTests ?? classified.wantsTests,
          maxResults,
        });
      }
      stoppedReason = fusedHits.length > 0 ? "adaptive_expanded_complete" : "no_matches";
    } else if (fusedHits.length === 0) {
      stoppedReason = "no_matches";
    }

    // Stage 6 — Verify top hits against live disk filesystem
    let staleSkipped = 0;
    if (req.verifyOnDisk !== false && fusedHits.length > 0) {
      const verified = await verifySearchHitsOnDisk(canonicalRootPath, fusedHits, Math.min(25, maxResults));
      fusedHits = verified.verified.slice(0, maxResults);
      staleSkipped = verified.staleSkipped;
    }

    const persistentCov = storage?.discovery
      ? storage.discovery.getCoverageSummary({ rootKey })
      : null;

    const finalCoverage: IndexCoverage = {
      ...ws.trigramIndex.getCoverage(),
      usedLiveFallback,
      ...(staleSkipped > 0 ? { status: "potentially_stale" as const } : {}),
      ...(persistentCov?.latestRun ? { discoveryStatus: persistentCov.latestRun.status } : {}),
      ...(persistentCov ? { searchCoverage: persistentCov.searchCoverage } : {}),
      ...(persistentCov ? { semanticIndexCoverage: persistentCov.semanticIndexCoverage } : {}),
    };

    const files = [...new Set(fusedHits.map((h) => h.file))].slice(0, maxResults);

    // Trigger non-blocking background trigram warmup if unindexed so next query is instant
    if (finalCoverage.indexedFiles === 0 && !finalCoverage.indexingInProgress && !req.signal?.aborted) {
      void this.startBackgroundIndexing(canonicalRootPath);
    }

    return {
      query: req.query,
      intent: plan.intent,
      plan,
      coverage: finalCoverage,
      ...(semanticRetrievalCoverage ? { semanticRetrievalCoverage } : {}),
      hits: fusedHits,
      files,
      symbols: dedupeSymbols(collectedSymbols).slice(0, 25),
      dependencies: collectedDeps.slice(0, 30),
      elapsedMs: Number((performance.now() - startedAt).toFixed(2)),
      stoppedReason,
    };
  }
}

function dedupeSymbols(
  items: SearchExecutionResult["symbols"],
): SearchExecutionResult["symbols"] {
  const seen = new Set<string>();
  const out: SearchExecutionResult["symbols"] = [];
  for (const s of items) {
    const key = `${s.file}:${s.line}:${s.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}

let sharedSearchEngine: UnifiedSearchEngine | null = null;

export function getUnifiedSearchEngine(): UnifiedSearchEngine {
  if (!sharedSearchEngine) {
    sharedSearchEngine = new UnifiedSearchEngine();
  }
  return sharedSearchEngine;
}

export function resetUnifiedSearchEngineForTests(): void {
  sharedSearchEngine?.disposeAll();
  sharedSearchEngine = null;
}

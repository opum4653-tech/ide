/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from "node:fs";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import type { DiscoveryRunStatus, DualCoverageSummary } from "@app/storage";
import {
  analyzeWorkspaceProject,
  getWorkspaceAnalysisStatus,
  invalidateWorkspaceAnalysis,
  type WorkspaceAnalysisSnapshot,
  type WorkspaceGitSummary,
} from "../../../workspace/projectAnalyzer";
import type { ComputeLanguageCount } from "../../../worker/computeWorkerHost";
import { peekBrainStorage } from "../brain/runtimeStore";
import { resolveCanonicalRootIdentity } from "./rootIdentity";
import { getUnifiedSearchEngine } from "./searchEngine";

export type RepoScaleBand = "tiny" | "medium" | "large" | "massive";

export interface RepositoryProfile {
  rootKey: string;
  canonicalRootPath: string;
  projectName: string;
  caseSensitiveVolume: boolean;
  totalFiles: number;
  dirCount: number;
  scaleBand: RepoScaleBand;
  countsExact: boolean;
  truncatedPreview: boolean;
  packageManager: string | null;
  stack: string[];
  languages: ComputeLanguageCount[];
  entrypoints: string[];
  git: WorkspaceGitSummary | null;
  manifestMarkers: string[];
  indexHealth: {
    discoveryStatus: DiscoveryRunStatus | "uninitialized";
    searchCompleteness: DualCoverageSummary["searchCoverage"]["completeness"] | "uninitialized";
    semanticCompleteness: DualCoverageSummary["semanticIndexCoverage"]["completeness"] | "uninitialized";
    indexedFiles: number;
    eligibleSearchFiles: number;
    eligibleChunks: number;
    embeddedChunks: number;
    hasSymbolGraph: boolean;
  };
  analyzedAt: number;
  durationMs: number;
}

const PROFILE_TTL_MS = 30_000;
const MAX_CACHED_PROFILES = 24;
const MANIFEST_MARKERS = [
  "package.json",
  "pnpm-workspace.yaml",
  "tsconfig.json",
  "pyproject.toml",
  "requirements.txt",
  "Cargo.toml",
  "go.mod",
  "composer.json",
  "pom.xml",
] as const;

export function classifyRepoScaleBand(totalFiles: number): RepoScaleBand {
  if (totalFiles >= 50_000) return "massive";
  if (totalFiles >= 5_000) return "large";
  if (totalFiles >= 500) return "medium";
  return "tiny";
}

/**
 * Extends canonical `workspace/projectAnalyzer.ts` with exact PathIndex + SQLite coverage hydration
 * so downstream planner/agent decisions never mistake an 8K startup preview for total repository scale.
 */
export class RepositoryProfiler {
  private readonly cache = new Map<string, { at: number; profile: RepositoryProfile }>();

  invalidate(rawRoot: string): void {
    const key = resolveCanonicalRootIdentity(rawRoot).rootKey;
    this.cache.delete(key);
    invalidateWorkspaceAnalysis(rawRoot);
  }

  clearForTests(): void {
    this.cache.clear();
  }

  async profile(
    rawRoot: string,
    options: { force?: boolean; allowWorkerScan?: boolean } = {},
  ): Promise<RepositoryProfile> {
    const startedAt = performance.now();
    const identity = resolveCanonicalRootIdentity(rawRoot);
    const now = Date.now();

    if (!options.force) {
      const cached = this.cache.get(identity.rootKey);
      if (cached && now - cached.at < PROFILE_TTL_MS) {
        return cached.profile;
      }
    }

    // Reuse existing canonical project analyzer snapshot (optionally running worker analysis)
    let base: WorkspaceAnalysisSnapshot = getWorkspaceAnalysisStatus(identity.canonicalRootPath);
    if (options.force || (base.phase === "idle" && options.allowWorkerScan !== false)) {
      base = await analyzeWorkspaceProject(identity.canonicalRootPath, { force: Boolean(options.force) });
    }

    const storage = peekBrainStorage();
    const discoveryCov = storage?.discovery
      ? storage.discovery.getCoverageSummary({ rootKey: identity.rootKey })
      : null;
    const hasSymbolGraph = Boolean(storage?.codebase?.hasIndexedFiles(identity.rootKey));

    const ws = getUnifiedSearchEngine().getOrCreateWorkspace(identity.canonicalRootPath);
    const pathStats = ws.pathIndex.getStats();
    const pathWarm = ws.pathIndex.isWarm();

    const discoveryFiles = discoveryCov?.searchCoverage.eligibleSearchFiles ?? 0;
    const pathFiles = pathStats.totalKnownFiles;
    const discoveryComplete = discoveryCov?.latestRun?.status === "complete";

    // Hydrate true repository count whenever PathIndex or SQLite Discovery holds a complete view
    let totalFiles = base.fileCount;
    let countsExact = !base.truncated && base.phase === "analyzed";
    if (discoveryComplete && discoveryFiles > 0) {
      totalFiles = discoveryFiles;
      countsExact = true;
    } else if (pathWarm && pathFiles > 0) {
      totalFiles = Math.max(totalFiles, pathFiles);
      countsExact = true;
    } else if (discoveryFiles > totalFiles) {
      totalFiles = discoveryFiles;
    }

    const manifestMarkers = MANIFEST_MARKERS.filter((m) => existsSync(join(identity.canonicalRootPath, m)));

    const profile: RepositoryProfile = {
      rootKey: identity.rootKey,
      canonicalRootPath: identity.canonicalRootPath,
      projectName: base.projectName,
      caseSensitiveVolume: identity.caseSensitiveVolume,
      totalFiles,
      dirCount: base.dirCount,
      scaleBand: classifyRepoScaleBand(totalFiles),
      countsExact,
      truncatedPreview: Boolean(base.truncated) && !countsExact,
      packageManager: base.packageManager,
      stack: base.stack,
      languages: base.languages,
      entrypoints: base.entrypoints,
      git: base.git,
      manifestMarkers,
      indexHealth: {
        discoveryStatus: discoveryCov?.latestRun?.status ?? "uninitialized",
        searchCompleteness: discoveryCov?.searchCoverage.completeness ?? "uninitialized",
        semanticCompleteness: discoveryCov?.semanticIndexCoverage.completeness ?? "uninitialized",
        indexedFiles: Math.max(discoveryCov?.searchCoverage.indexedFiles ?? 0, ws.trigramIndex.getCoverage().indexedFiles),
        eligibleSearchFiles: discoveryFiles,
        eligibleChunks: discoveryCov?.semanticIndexCoverage.eligibleChunks ?? 0,
        embeddedChunks: discoveryCov?.semanticIndexCoverage.embeddedChunks ?? 0,
        hasSymbolGraph,
      },
      analyzedAt: Date.now(),
      durationMs: Number((performance.now() - startedAt).toFixed(2)),
    };

    if (this.cache.has(identity.rootKey)) {
      this.cache.delete(identity.rootKey);
    }
    this.cache.set(identity.rootKey, { at: Date.now(), profile });
    while (this.cache.size > MAX_CACHED_PROFILES) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
    }

    return profile;
  }
}

let sharedProfiler: RepositoryProfiler | null = null;

export function getRepositoryProfiler(): RepositoryProfiler {
  if (!sharedProfiler) {
    sharedProfiler = new RepositoryProfiler();
  }
  return sharedProfiler;
}

export function profileWorkspaceRepository(
  rawRoot: string,
  options?: { force?: boolean; allowWorkerScan?: boolean },
): Promise<RepositoryProfile> {
  return getRepositoryProfiler().profile(rawRoot, options);
}

export function resetRepositoryProfilerForTests(): void {
  sharedProfiler?.clearForTests();
  sharedProfiler = null;
}

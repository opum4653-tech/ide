/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { closeStorage, openStorage } from "@app/storage";
import { afterAll, describe, expect, it } from "vitest";
import { createBrainStorageFromDriver, setBrainStorageForTests } from "../../../../../../../packages/agents/brain/src/runtimeStore";
import { RepositoryPathIndex } from "../../search/pathIndex";
import { getUnifiedSearchEngine, resetUnifiedSearchEngineForTests } from "../../search/searchEngine";
import { ShardedTrigramIndex } from "../../search/trigramIndex";
import { runSearchSubagentQuery } from "../../../../../../../packages/agents/main/subagents/search/src/query";
import { searchWorkspaceTsSymbols } from "../../../../../../../packages/agents/tools/src/ast/symbols/symbols";
import { workspaceSearch } from "../../workspace/workspaceSearch";
import { CodebaseIndexer } from "../codebaseIndexer";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function dirSizeBytes(dir: string): number {
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) total += dirSizeBytes(full);
    else if (entry.isFile()) total += statSync(full).size;
  }
  return total;
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx]!;
}

function generateSyntheticCorpus(root: string, fileCount: number): { targetPath: string; needleToken: string } {
  const needleIndex = Math.floor(fileCount * 0.85);
  const needleToken = "quantumReserveCreditLedger991";
  let targetPath = "";

  // Group 100 files per leaf dir so 100K-200K files create cleanly without OS dir overhead explosion
  const dirsCreated = new Set<string>();
  for (let i = 0; i < fileCount; i += 1) {
    const pkgIdx = Math.floor(i / 2000) % 100;
    const modIdx = Math.floor(i / 100) % 20;
    const dir = join(root, "packages", `pkg${pkgIdx}`, "src", `mod${modIdx}`);
    if (!dirsCreated.has(dir)) {
      mkdirSync(dir, { recursive: true });
      dirsCreated.add(dir);
    }
    const file = join(dir, `service_${i}.ts`);
    const isTarget = i === needleIndex;
    const isCommonMatch = i % 200 === 0;
    const content = isTarget
      ? `export function ${needleToken}(userId: string, amount: number): boolean {\n  // Unique target deep beyond 1200-file cutoff\n  return amount > 0 && userId.length > 0;\n}\n`
      : isCommonMatch
        ? `export function computeRoutingWeight_${i}(provider: string): number {\n  return provider === "deepseek" ? 1 : 0;\n}\n`
        : `export class WorkerModule${i} {\n  readonly id = ${i};\n  run(input: string): string { return input.trim(); }\n}\n`;
    writeFileSync(file, content, "utf8");
    if (isTarget) {
      targetPath = `packages/pkg${pkgIdx}/src/mod${modIdx}/service_${i}.ts`;
    }
  }
  return { targetPath, needleToken };
}

afterAll(() => {
  setBrainStorageForTests(null);
  resetUnifiedSearchEngineForTests();
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Section 11 — Search Brain Multi-Scale Performance & Accuracy Benchmark", () => {
  it("benchmarks Search Brain on the live NinIDE repository + 10K synthetic corpus", async () => {
    const ninideRoot = process.cwd();
    const { rgPath } = await import("@vscode/ripgrep");
    const ninideCache = makeTempDir("bench-ninide-idx-");
    const ninideDbDir = makeTempDir("bench-ninide-db-");
    const ninideOpened = await openStorage({ filePath: join(ninideDbDir, "brain.sqlite"), appVersion: "test" });

    try {
      const ninideBundle = createBrainStorageFromDriver(ninideOpened.driver);
      setBrainStorageForTests(ninideBundle);

      const engine = getUnifiedSearchEngine();
      const ws = engine.getOrCreateWorkspace(ninideRoot, ninideCache);

      // Build persistent PathIndex + Trigram Shards on real NinIDE repo
      const tBuildStart = performance.now();
      const trigramBuild = await ws.trigramIndex.buildFullOrIncremental({ shardSize: 16_384 });
      const buildMs = performance.now() - tBuildStart;

      // Measure workspaceSearch (warm path index)
      const tWs = performance.now();
      const wsRes = await workspaceSearch("codebaseIndexer", { cwd: ninideRoot, limit: 20 });
      const wsMs = performance.now() - tWs;

      // Measure grep warm P50/P95 vs rg live scan
      const grepLatencies: number[] = [];
      let rareMatches = 0;
      for (let i = 0; i < 15; i += 1) {
        const t0 = performance.now();
        const r = await engine.grep(ninideRoot, { pattern: "BrainAgentController", literal: true });
        grepLatencies.push(performance.now() - t0);
        if (i === 0) rareMatches = r.matches.length;
      }
      grepLatencies.sort((a, b) => a - b);

      const tRg = performance.now();
      const rgOut = execFileSync(
        rgPath,
        ["--json", "--fixed-strings", "-g", "!node_modules", "-g", "!.git", "-g", "!.dev", "-g", "!dist", "--", "BrainAgentController", "."],
        { cwd: ninideRoot, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
      );
      const rgMs = performance.now() - tRg;
      const rgHits = rgOut.split("\n").filter((l) => l.includes('"type":"match"')).length;

      // Measure searchSubagent
      const tSub = performance.now();
      const subRes = await runSearchSubagentQuery(ninideRoot, "BrainAgentController", undefined, 25, ["src"]);
      const subMs = performance.now() - tSub;

      // Measure indexed symbols vs baseline
      const indexer = new CodebaseIndexer(() => ninideBundle.codebase);
      const tIdxSym = performance.now();
      await indexer.indexWorkspaceRoot(join(ninideRoot, "src/app/code/electronMain/host/agent"), { maxFiles: 500 });
      const symIdxMs = performance.now() - tIdxSym;

      console.log(
        `[after-ninide] files=${ws.pathIndex.getStats().totalKnownFiles} buildMs=${buildMs.toFixed(1)} idxDiskKB=${Math.round(dirSizeBytes(ninideCache) / 1024)} | workspaceSearch=${wsMs.toFixed(1)}ms(${wsRes.source}) | trigramGrep p50=${percentile(grepLatencies, 50).toFixed(1)}ms p95=${percentile(grepLatencies, 95).toFixed(1)}ms hits=${rareMatches} vs rg=${rgMs.toFixed(1)}ms(${rgHits}) | subagent=${subMs.toFixed(1)}ms(matches=${subRes.matches.length}) | astBatchMs=${symIdxMs.toFixed(1)}ms`,
      );

      expect(rareMatches).toBeGreaterThanOrEqual(1);
      expect(subRes.matches.length).toBeGreaterThanOrEqual(1);
    } finally {
      await closeStorage(ninideOpened);
      setBrainStorageForTests(null);
      resetUnifiedSearchEngineForTests();
    }

    // 10K synthetic corpus benchmark (vs old 0% false-negative baseline)
    const corpus10k = makeTempDir("bench-10k-src-");
    const cache10k = makeTempDir("bench-10k-cache-");
    const { targetPath, needleToken } = generateSyntheticCorpus(corpus10k, 10_000);

    const pathIndex = new RepositoryPathIndex(corpus10k, cache10k);
    const trigram = new ShardedTrigramIndex(corpus10k, pathIndex, join(cache10k, "trigrams"));

    const tBuild10k = performance.now();
    const build10k = await trigram.buildFullOrIncremental({ shardSize: 16_384 });
    const build10kMs = performance.now() - tBuild10k;

    const warmRare: number[] = [];
    let found10k = false;
    let cand10k = 0;
    for (let i = 0; i < 20; i += 1) {
      const t0 = performance.now();
      const res = await trigram.search({ pattern: needleToken, literal: true });
      warmRare.push(performance.now() - t0);
      if (i === 0) {
        found10k = res.matches.some((m) => m.file === targetPath);
        cand10k = res.candidateFiles;
      }
    }
    warmRare.sort((a, b) => a - b);

    const tNoMatch = performance.now();
    const noMatchRes = await trigram.search({ pattern: "totallyAbsentTokenXYZ999", literal: true });
    const noMatchMs = performance.now() - tNoMatch;

    const tCommon = performance.now();
    const commonRes = await trigram.search({ pattern: "computeRoutingWeight_", literal: true, maxMatches: 50 });
    const commonMs = performance.now() - tCommon;

    const tRegex = performance.now();
    const regexRes = await trigram.search({ pattern: "quantumReserve.*Ledger[0-9]+", literal: false });
    const regexMs = performance.now() - tRegex;

    const tPath = performance.now();
    const pathRes = pathIndex.searchPaths({ pattern: "service_8500.ts" });
    const pathMs = performance.now() - tPath;

    const tInc = performance.now();
    writeFileSync(join(corpus10k, targetPath), `export function updated_${needleToken}() { return true; }\n`, "utf8");
    trigram.notifyFileChanged(targetPath);
    const incSearch = await trigram.search({ pattern: `updated_${needleToken}`, literal: true });
    const incMs = performance.now() - tInc;

    const tRg10k = performance.now();
    execFileSync(rgPath, ["--json", "--fixed-strings", "--", needleToken, "."], { cwd: corpus10k, encoding: "utf8" });
    const rg10kMs = performance.now() - tRg10k;

    console.log(
      `[after-10k] files=${build10k.indexedFiles} buildMs=${build10kMs.toFixed(1)} diskMB=${(dirSizeBytes(cache10k) / (1024 * 1024)).toFixed(2)} | rare p50=${percentile(warmRare, 50).toFixed(2)}ms p95=${percentile(warmRare, 95).toFixed(2)}ms cand=${cand10k} found=${found10k} vs rg=${rg10kMs.toFixed(1)}ms | noMatch=${noMatchMs.toFixed(2)}ms(${noMatchRes.matches.length}) | common=${commonMs.toFixed(2)}ms(${commonRes.matches.length}) | regex=${regexMs.toFixed(2)}ms(${regexRes.matches.length}) | path=${pathMs.toFixed(2)}ms(${pathRes.length}) | incrEdit=${incMs.toFixed(2)}ms(${incSearch.matches.length})`,
    );

    expect(found10k).toBe(true);
    expect(incSearch.matches.length).toBe(1);
    expect(noMatchRes.matches.length).toBe(0);
    trigram.dispose();
  }, 120_000);

  it("scales cleanly to 100K+ files when NINSOR_SEARCH_BENCH_LARGE=1 is set", async () => {
    const scale = Number(process.env.NINSOR_SEARCH_BENCH_LARGE ?? 0);
    if (!Number.isFinite(scale) || scale < 50_000) return;

    const { rgPath } = await import("@vscode/ripgrep");
    const rootLarge = makeTempDir(`bench-${scale}-src-`);
    const cacheLarge = makeTempDir(`bench-${scale}-cache-`);
    const { targetPath, needleToken } = generateSyntheticCorpus(rootLarge, scale);

    const pathIndex = new RepositoryPathIndex(rootLarge, cacheLarge);
    const trigram = new ShardedTrigramIndex(rootLarge, pathIndex, join(cacheLarge, "trigrams"));

    const memBeforeMB = Math.round(process.memoryUsage().rss / (1024 * 1024));
    const tBuild = performance.now();
    const buildRes = await trigram.buildFullOrIncremental({ shardSize: 16_384 });
    const buildMs = performance.now() - tBuild;
    const memAfterBuildMB = Math.round(process.memoryUsage().rss / (1024 * 1024));

    // Cold reload from disk into fresh instance (cold P50/P95)
    trigram.dispose();
    const coldSamples: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      const pCold = new RepositoryPathIndex(rootLarge, cacheLarge);
      const tCold = new ShardedTrigramIndex(rootLarge, pCold, join(cacheLarge, "trigrams"));
      const t0 = performance.now();
      await pCold.loadFromSnapshot();
      await tCold.loadFromDisk();
      await tCold.search({ pattern: needleToken, literal: true });
      coldSamples.push(performance.now() - t0);
      tCold.dispose();
    }
    coldSamples.sort((a, b) => a - b);

    // Warm queries P50 / P95 + concurrent throughput
    const pWarm = new RepositoryPathIndex(rootLarge, cacheLarge);
    await pWarm.loadFromSnapshot();
    const tWarm = new ShardedTrigramIndex(rootLarge, pWarm, join(cacheLarge, "trigrams"));
    await tWarm.loadFromDisk();

    const warmSamples: number[] = [];
    let found = false;
    for (let i = 0; i < 20; i += 1) {
      const t0 = performance.now();
      const res = await tWarm.search({ pattern: needleToken, literal: true });
      warmSamples.push(performance.now() - t0);
      if (i === 0) found = res.matches.some((m) => m.file === targetPath);
    }
    warmSamples.sort((a, b) => a - b);

    const tConc = performance.now();
    await Promise.all([
      tWarm.search({ pattern: needleToken, literal: true }),
      tWarm.search({ pattern: "computeRoutingWeight_", literal: true, maxMatches: 30 }),
      tWarm.search({ pattern: "absentXYZ123", literal: true }),
      Promise.resolve(pWarm.searchPaths({ pattern: "service_85000.ts" })),
    ]);
    const concMs = performance.now() - tConc;

    const tRg = performance.now();
    execFileSync(rgPath, ["--json", "--fixed-strings", "--", needleToken, "."], { cwd: rootLarge, encoding: "utf8" });
    const rgMs = performance.now() - tRg;

    console.log(
      `[scale-${scale}] indexed=${buildRes.indexedFiles} shards=${buildRes.shardsBuilt} buildMs=${buildMs.toFixed(0)} diskMB=${(dirSizeBytes(cacheLarge) / (1024 * 1024)).toFixed(2)} rssMB=${memBeforeMB}->${memAfterBuildMB} | cold p50=${percentile(coldSamples, 50).toFixed(1)}ms | warm p50=${percentile(warmSamples, 50).toFixed(1)}ms p95=${percentile(warmSamples, 95).toFixed(1)}ms found=${found} | 4wayConc=${concMs.toFixed(1)}ms | rgLive=${rgMs.toFixed(1)}ms`,
    );

    expect(found).toBe(true);
    tWarm.dispose();
  }, 300_000);
});

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, mkdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { RepositoryPathIndex } from "../../../node/search/pathIndex";
import { buildTrigramQueryPlan, extractUniqueLowerTrigramsFromBuffer } from "../../../node/search/trigramCodec";
import { ShardedTrigramIndex } from "../../../node/search/trigramIndex";
import { getUnifiedSearchEngine, resetUnifiedSearchEngineForTests } from "../../../node/search/searchEngine";

const tempDirs: string[] = [];

function makeTempDir(prefix = "app-trgm-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  resetUnifiedSearchEngineForTests();
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Search Brain Multi-Index Engine (Index A PathIndex + Index B Sharded Trigrams)", () => {
  it("extracts lower-folded trigrams without allocations and generates safe regex query plans", () => {
    const tris = extractUniqueLowerTrigramsFromBuffer(Buffer.from("reserveCredits\n"));
    expect(tris.length).toBeGreaterThan(5);

    const exactPlan = buildTrigramQueryPlan("reserveCredits", true);
    expect(exactPlan?.orClauses.length).toBe(1);

    const altPlan = buildTrigramQueryPlan("(reserveCredits|settleLedger)", false);
    expect(altPlan?.orClauses.length).toBe(2);

    // Unsafe short regex without >=3-byte literal must return null to force live ripgrep (zero false negatives)
    const unsafePlan = buildTrigramQueryPlan("a.*b|z", false);
    expect(unsafePlan).toBeNull();
  });

  it("indexes files in binary shards, searches fast, handles edits/deletes/renames via live overlay, and shields secrets", async () => {
    const root = makeTempDir("trgm-ws-");
    const cacheDir = makeTempDir("trgm-cache-");
    mkdirSync(join(root, "src", "auth"), { recursive: true });
    mkdirSync(join(root, "src", "নিনসর"), { recursive: true });
    mkdirSync(join(root, "docs"), { recursive: true });

    writeFileSync(
      join(root, "src", "auth", "tokenVerifier.ts"),
      "export function verifyAuthToken(tok: string): boolean {\n  return tok.startsWith('ninsor_');\n}\n",
    );
    writeFileSync(
      join(root, "src", "নিনসর", "unicodeModule.ts"),
      "export const unicodeGreetingBanner = 'hello_unicode_search';\n",
    );
    writeFileSync(join(root, ".env"), "SECRET_KEY=should_never_leak_12345\n");
    writeFileSync(join(root, "docs", "notes.md"), "Verify token flow documentation.\n");

    const pathIndex = new RepositoryPathIndex(root, cacheDir);
    const trigram = new ShardedTrigramIndex(root, pathIndex, join(cacheDir, "trigrams"));

    const buildRes = await trigram.buildFullOrIncremental({ shardSize: 2 });
    expect(buildRes.indexedFiles).toBe(3);
    expect(buildRes.shardsBuilt).toBeGreaterThanOrEqual(2);
    expect(trigram.getCoverage().status).toBe("fully_indexed");

    // Reload from disk in fresh instance to verify persistence
    const pathIndex2 = new RepositoryPathIndex(root, cacheDir);
    await pathIndex2.ensureBuilt();
    const trigram2 = new ShardedTrigramIndex(root, pathIndex2, join(cacheDir, "trigrams"));
    expect(await trigram2.loadFromDisk()).toBe(true);

    // Exact search finds definition
    const exactRes = await trigram2.search({ pattern: "verifyAuthToken", literal: true });
    expect(exactRes.usedLiveFallback).toBe(false);
    expect(exactRes.matches.some((m) => m.file === "src/auth/tokenVerifier.ts" && m.line === 1)).toBe(true);

    // Unicode file search works cleanly
    const uniRes = await trigram2.search({ pattern: "hello_unicode_search", literal: true });
    expect(uniRes.matches.some((m) => m.file.includes("unicodeModule.ts"))).toBe(true);

    // .env sensitive file is never indexed or leaked
    const envRes = await trigram2.search({ pattern: "should_never_leak_12345", literal: true });
    expect(envRes.matches).toHaveLength(0);

    // PathIndex O(1) filename search and glob search
    const pathHits = pathIndex2.searchPaths({ pattern: "tokenVerifier.ts" });
    expect(pathHits[0]?.relPath).toBe("src/auth/tokenVerifier.ts");
    const globHits = pathIndex2.searchPaths({ pattern: "src/**/*.ts" });
    expect(globHits.length).toBe(2);

    // Incremental mutation: update file, add new file, delete docs/notes.md
    writeFileSync(
      join(root, "src", "auth", "tokenVerifier.ts"),
      "export function verifyStrictSessionToken(tok: string): boolean {\n  return tok.length > 16;\n}\n",
    );
    trigram2.notifyFileChanged("src/auth/tokenVerifier.ts");
    pathIndex2.upsertLiveFile("src/auth/tokenVerifier.ts", 95, Date.now());

    writeFileSync(join(root, "src", "auth", "freshCreated.ts"), "export const brandNewTokenHelper = true;\n");
    trigram2.notifyFileChanged("src/auth/freshCreated.ts");
    pathIndex2.upsertLiveFile("src/auth/freshCreated.ts", 42, Date.now());

    unlinkSync(join(root, "docs", "notes.md"));
    trigram2.notifyFileDeleted("docs/notes.md");
    pathIndex2.deleteLiveFile("docs/notes.md");

    // Stale function must disappear, new function + new file must appear immediately via overlay
    const staleOld = await trigram2.search({ pattern: "verifyAuthToken", literal: true });
    expect(staleOld.matches).toHaveLength(0);

    const newEdited = await trigram2.search({ pattern: "verifyStrictSessionToken", literal: true });
    expect(newEdited.matches.some((m) => m.file === "src/auth/tokenVerifier.ts")).toBe(true);

    const newCreated = await trigram2.search({ pattern: "brandNewTokenHelper", literal: true });
    expect(newCreated.matches.some((m) => m.file === "src/auth/freshCreated.ts")).toBe(true);

    const deletedDoc = await trigram2.search({ pattern: "Verify token flow documentation", literal: true });
    expect(deletedDoc.matches).toHaveLength(0);

    // Short pattern (<3 chars) conservatively falls back to ripgrep live search without false negatives
    const shortRes = await trigram2.search({ pattern: "16", literal: true });
    expect(shortRes.usedLiveFallback).toBe(true);
    expect(shortRes.matches.some((m) => m.file === "src/auth/tokenVerifier.ts")).toBe(true);

    trigram2.dispose();
  });

  it("recovers gracefully when a shard binary is corrupted and handles AbortSignal cancellation", async () => {
    const root = makeTempDir("trgm-corrupt-");
    const cacheDir = makeTempDir("trgm-corrupt-cache-");
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(root, "src", "alpha.ts"), "export const alphaSentinelMarker = 101;\n");

    const pathIndex = new RepositoryPathIndex(root, cacheDir);
    const trigram = new ShardedTrigramIndex(root, pathIndex, join(cacheDir, "trigrams"));
    await trigram.buildFullOrIncremental();

    // Corrupt gen_1/shard_0.nidx on disk
    writeFileSync(join(cacheDir, "trigrams", "gen_1", "shard_0.nidx"), "CORRUPTED_BYTES");

    const pathIndex2 = new RepositoryPathIndex(root, cacheDir);
    const trigram2 = new ShardedTrigramIndex(root, pathIndex2, join(cacheDir, "trigrams"));
    expect(await trigram2.loadFromDisk()).toBe(false);

    // Search must recover via live ripgrep fallback instead of crashing
    const res = await trigram2.search({ pattern: "alphaSentinelMarker", literal: true });
    expect(res.usedLiveFallback).toBe(true);
    expect(res.matches.some((m) => m.file === "src/alpha.ts")).toBe(true);

    // Cancellation respects AbortSignal cleanly
    const ac = new AbortController();
    ac.abort();
    const engine = getUnifiedSearchEngine();
    const aborted = await engine.grep(root, { pattern: "alphaSentinelMarker", literal: true, signal: ac.signal }).catch(() => "aborted");
    expect(aborted).toBe("aborted");

    trigram2.dispose();
  });
});

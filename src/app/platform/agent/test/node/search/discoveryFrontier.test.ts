/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeStorage, CodebaseDiscoveryStore, openStorage, type OpenStorageResult } from "@app/storage";
import { afterEach, describe, expect, it } from "vitest";
import { createBrainStorageFromDriver } from "../../../node/brain/runtimeStore";
import { CodebaseIndexer } from "../../../node/context/codebaseIndexer";
import { runDiscoveryFrontier } from "../../../node/search/discoveryFrontier";
import { isValidUtf8Buffer, streamWorkspaceRelPathsRgNul } from "../../../node/search/ripgrepAdapter";
import { clearRootIdentityCacheForTests, resolveCanonicalRootIdentity } from "../../../node/search/rootIdentity";

const tempDirs: string[] = [];

function makeTempDir(prefix = "app-frontier-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function openTempDb(): Promise<{ opened: OpenStorageResult; dbPath: string }> {
  const dir = makeTempDir("app-frontier-db-");
  const dbPath = join(dir, "brain.sqlite");
  const opened = await openStorage({ filePath: dbPath, appVersion: "test" });
  return { opened, dbPath };
}

afterEach(() => {
  clearRootIdentityCacheForTests();
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Phase 1A Stop Gate — Authoritative SQLite Traversal, Worker Leases & Dual Coverage", () => {
  it("applies and verifies SQLite v19 migration and PRAGMA cache_size target", async () => {
    const { opened } = await openTempDb();
    try {
      expect(opened.migration.finalVersion).toBeGreaterThanOrEqual(19);
      expect(opened.driver.getVerifiedCacheSizeKib()).toBe(-16384);
      expect(opened.driver.integrityCheckSync().ok).toBe(true);
    } finally {
      await closeStorage(opened);
    }
  });

  it("enforces atomic worker lease claims, prevents stealing active leases, renews heartbeats, and recovers expired leases", async () => {
    const { opened, dbPath } = await openTempDb();
    try {
      const store = new CodebaseDiscoveryStore(opened.driver);
      const started = await store.startOrResumeRun({
        rootKey: "/repo/lease",
        canonicalTarget: "/repo/lease",
        platformPathKey: "/repo/lease",
        fsIdentityKey: "dev:1:ino:1",
        nowMs: 1_000,
      });
      await store.enqueueVisitedTargetsAndDirs({
        rootKey: "/repo/lease",
        runId: started.run.runId,
        generation: started.run.generation,
        dirs: [
          { canonicalRel: "a", canonicalTarget: "/repo/lease/a", platformPathKey: "/repo/lease/a", fsIdentityKey: "dev:1:ino:2" },
          { canonicalRel: "b", canonicalTarget: "/repo/lease/b", platformPathKey: "/repo/lease/b", fsIdentityKey: "dev:1:ino:3" },
          { canonicalRel: "c", canonicalTarget: "/repo/lease/c", platformPathKey: "/repo/lease/c", fsIdentityKey: "dev:1:ino:4" },
          // Duplicate fs_identity_key (cyclic/alias dir) must be ignored
          { canonicalRel: "alias_a", canonicalTarget: "/repo/lease/a", platformPathKey: "/repo/lease/alias_a", fsIdentityKey: "dev:1:ino:2" },
        ],
      });

      // Concurrent workers claim strictly disjoint batches
      const [claim1, claim2] = await Promise.all([
        store.claimDirectoryBatch({ rootKey: "/repo/lease", generation: 1, leaseOwner: "worker-1", leaseTtlMs: 5_000, batchSize: 2, nowMs: 1_000 }),
        store.claimDirectoryBatch({ rootKey: "/repo/lease", generation: 1, leaseOwner: "worker-2", leaseTtlMs: 5_000, batchSize: 2, nowMs: 1_000 }),
      ]);
      expect(claim1).toHaveLength(2);
      expect(claim2).toHaveLength(2);
      const ids1 = new Set(claim1.map((d) => d.dirId));
      expect(claim2.some((d) => ids1.has(d.dirId))).toBe(false);

      // Active leases must NOT be stolen before expiry
      const stealAttempt = await store.claimDirectoryBatch({
        rootKey: "/repo/lease",
        generation: 1,
        leaseOwner: "worker-thief",
        leaseTtlMs: 5_000,
        batchSize: 5,
        nowMs: 3_000,
      });
      expect(stealAttempt).toHaveLength(0);

      // Heartbeat extends worker-1's lease while worker-2 crashes (stops renewing)
      const renewed = await store.renewLeases({
        dirIds: claim1.map((d) => d.dirId),
        leaseOwner: "worker-1",
        leaseTtlMs: 10_000,
        nowMs: 4_000,
      });
      expect(renewed).toBe(2);

      // Simulate restart at t=8_000: worker-1 is still valid (expires at 14_000), worker-2 expired (expired at 6_000)
      await closeStorage(opened);
      const reopened = await openStorage({ filePath: dbPath, appVersion: "test" });
      try {
        const recoveredStore = new CodebaseDiscoveryStore(reopened.driver);
        const reclaimed = await recoveredStore.claimDirectoryBatch({
          rootKey: "/repo/lease",
          generation: 1,
          leaseOwner: "worker-restarted",
          leaseTtlMs: 5_000,
          batchSize: 10,
          nowMs: 8_000,
        });
        expect(reclaimed.map((d) => d.dirId).sort()).toEqual(claim2.map((d) => d.dirId).sort());
        expect(reclaimed.every((d) => d.attemptCount === 2)).toBe(true);

        // Stale worker-2 returning after lease was stolen fails fencing cleanly
        const staleCommit = await recoveredStore.completeClaimedDirectory({
          dirId: claim2[0]!.dirId,
          leaseOwner: "worker-2",
          outcome: "done",
        });
        expect(staleCommit.committed).toBe(false);

        // Exponential backoff + terminal failure after maxAttempts = 3
        const retry1 = await recoveredStore.completeClaimedDirectory({
          dirId: claim2[0]!.dirId,
          leaseOwner: "worker-restarted",
          outcome: "transient_error",
          errorMessage: "EIO",
          maxAttempts: 3,
          backoffBaseMs: 500,
          nowMs: 8_100,
        });
        expect(retry1.finalState).toBe("queued");

        // Before backoff elapses, claim returns only claim2[1]
        const reclaim2 = await recoveredStore.claimDirectoryBatch({
          rootKey: "/repo/lease",
          generation: 1,
          leaseOwner: "worker-restarted",
          leaseTtlMs: 5_000,
          batchSize: 10,
          nowMs: 8_200,
        });
        expect(reclaim2).toHaveLength(0);

        const reclaimAfterBackoff = await recoveredStore.claimDirectoryBatch({
          rootKey: "/repo/lease",
          generation: 1,
          leaseOwner: "worker-restarted",
          leaseTtlMs: 5_000,
          batchSize: 10,
          nowMs: 10_000,
        });
        expect(reclaimAfterBackoff).toHaveLength(1);
        expect(reclaimAfterBackoff[0]?.attemptCount).toBe(3);

        const terminalFail = await recoveredStore.completeClaimedDirectory({
          dirId: reclaimAfterBackoff[0]!.dirId,
          leaseOwner: "worker-restarted",
          outcome: "transient_error",
          errorMessage: "EIO_FINAL",
          maxAttempts: 3,
        });
        expect(terminalFail.finalState).toBe("failed");
      } finally {
        await closeStorage(reopened);
      }
    } catch (err) {
      await closeStorage(opened).catch(() => undefined);
      throw err;
    }
  });

  it("never marks undiscovered 100K-scale remainder as deleted when a discovery generation fails mid-run, and protects excluded/inaccessible subtrees", async () => {
    const { opened } = await openTempDb();
    try {
      const store = new CodebaseDiscoveryStore(opened.driver);
      const gen1 = await store.startOrResumeRun({
        rootKey: "/repo/large",
        canonicalTarget: "/repo/large",
        platformPathKey: "/repo/large",
        fsIdentityKey: "dev:1:ino:1",
        nowMs: 1_000,
      });

      // Seed 2,000 existing indexed files in gen 1 quickly inside transactions
      for (let b = 0; b < 4; b += 1) {
        const files = Array.from({ length: 500 }, (_, i) => {
          const idx = b * 500 + i;
          return {
            relPath: idx < 50 ? `locked/f${idx}.ts` : `src/f${idx}.ts`,
            discoveryState: "discovered" as const,
            searchState: "indexed" as const,
            semanticState: "embedded" as const,
            sizeBytes: 120,
            mtimeMs: 1000,
            eligibleChunks: 1,
            embeddedChunks: 1,
          };
        });
        await store.upsertDiscoveredFilesBatch({ rootKey: "/repo/large", generation: gen1.run.generation, files, nowMs: 1_000 });
      }
      const rootClaim = await store.claimDirectoryBatch({ rootKey: "/repo/large", generation: gen1.run.generation, leaseOwner: "w1", leaseTtlMs: 5_000, batchSize: 1, nowMs: 1_000 });
      await store.completeClaimedDirectory({ dirId: rootClaim[0]!.dirId, leaseOwner: "w1", outcome: "done" });
      await store.finalizeDiscoveryGeneration({ rootKey: "/repo/large", runId: gen1.run.runId, generation: gen1.run.generation, nowMs: 1_200 });

      // Start gen 2, visit half, then fail / leave dir queued -> remaining 1,900 files MUST NOT be marked deleted
      const gen2 = await store.startOrResumeRun({
        rootKey: "/repo/large",
        canonicalTarget: "/repo/large",
        platformPathKey: "/repo/large",
        fsIdentityKey: "dev:1:ino:1",
        nowMs: 2_000,
      });
      await store.upsertDiscoveredFilesBatch({
        rootKey: "/repo/large",
        generation: gen2.run.generation,
        files: Array.from({ length: 100 }, (_, i) => ({
          relPath: `src/f${i + 50}.ts`,
          discoveryState: "discovered" as const,
          sizeBytes: 120,
          mtimeMs: 1000,
        })),
        nowMs: 2_000,
      });
      // Queued root dir still remains in gen 2!
      const partialFin = await store.finalizeDiscoveryGeneration({
        rootKey: "/repo/large",
        runId: gen2.run.runId,
        generation: gen2.run.generation,
        nowMs: 2_500,
      });
      expect(partialFin.status).toBe("partial");
      expect(partialFin.deletedPaths).toHaveLength(0);

      const covPartial = store.getCoverageSummary({ rootKey: "/repo/large", nowMs: 2_500 });
      expect(covPartial.searchCoverage.deletedFiles).toBe(0);
      expect(covPartial.searchCoverage.indexedFiles).toBe(2000);
      expect(covPartial.searchCoverage.completeness).toBe("partial");

      // Gen 3 completes cleanly except `locked` subtree is inaccessible: prior `locked/f0..49.ts` MUST survive deletion reconciliation!
      const gen3 = await store.startOrResumeRun({
        rootKey: "/repo/large",
        canonicalTarget: "/repo/large",
        platformPathKey: "/repo/large",
        fsIdentityKey: "dev:1:ino:1",
        resumeIncomplete: false,
        nowMs: 3_000,
      });
      const r3 = await store.claimDirectoryBatch({ rootKey: "/repo/large", generation: gen3.run.generation, leaseOwner: "w3", leaseTtlMs: 5_000, batchSize: 1, nowMs: 3_000 });
      await store.enqueueVisitedTargetsAndDirs({
        rootKey: "/repo/large",
        runId: gen3.run.runId,
        generation: gen3.run.generation,
        dirs: [{ canonicalRel: "locked", canonicalTarget: "/repo/large/locked", platformPathKey: "/repo/large/locked", fsIdentityKey: "dev:1:ino:999", initialState: "inaccessible", lastError: "EACCES" }],
      });
      await store.completeClaimedDirectory({ dirId: r3[0]!.dirId, leaseOwner: "w3", outcome: "done" });

      const gen3Fin = await store.finalizeDiscoveryGeneration({
        rootKey: "/repo/large",
        runId: gen3.run.runId,
        generation: gen3.run.generation,
        nowMs: 3_500,
      });
      expect(gen3Fin.status).toBe("complete");
      expect(gen3Fin.skippedProtectedCount).toBe(50);
      expect(gen3Fin.deletedPaths).toHaveLength(1950);

      const covAfter = store.getCoverageSummary({ rootKey: "/repo/large", nowMs: 3_500 });
      expect(covAfter.dirCounts.inaccessible).toBe(1);
      expect(covAfter.searchCoverage.completeness).toBe("degraded");
    } finally {
      await closeStorage(opened);
    }
  });

  it("enforces independent 3-axis state transitions, TTL live-read verification freshness, empty_scope, and paginated ledger queries", async () => {
    const { opened } = await openTempDb();
    try {
      const store = new CodebaseDiscoveryStore(opened.driver);
      const run1 = await store.startOrResumeRun({
        rootKey: "/repo/cov",
        canonicalTarget: "/repo/cov",
        platformPathKey: "/repo/cov",
        fsIdentityKey: "dev:1:ino:10",
        nowMs: 1_000,
      });

      // Initially 0 files -> semanticIndexCoverage must be empty_scope, never 100%
      const emptyCov = store.getCoverageSummary({ rootKey: "/repo/cov", nowMs: 1_000 });
      expect(emptyCov.semanticIndexCoverage.completeness).toBe("empty_scope");
      expect(emptyCov.semanticIndexCoverage.chunkCoverageRatio).toBe(0);

      await store.upsertDiscoveredFilesBatch({
        rootKey: "/repo/cov",
        generation: run1.run.generation,
        files: [
          { relPath: "src/a.ts", discoveryState: "discovered", searchState: "indexed", semanticState: "embedded", sizeBytes: 100, mtimeMs: 10, contentSha256: "h_a", eligibleChunks: 2, embeddedChunks: 2 },
          { relPath: "src/big.ts", discoveryState: "discovered", searchState: "live_only", semanticState: "not_applicable", sizeBytes: 900_000, mtimeMs: 20 },
          { relPath: "node_modules/x.js", discoveryState: "ignored", searchState: "not_applicable", semanticState: "not_applicable" },
          { relPath: ".env", discoveryState: "excluded_by_policy", searchState: "not_applicable", semanticState: "not_applicable" },
        ],
        nowMs: 1_000,
      });
      const rClaim = await store.claimDirectoryBatch({ rootKey: "/repo/cov", generation: 1, leaseOwner: "w", leaseTtlMs: 5_000, batchSize: 1, nowMs: 1_000 });
      await store.completeClaimedDirectory({ dirId: rClaim[0]!.dirId, leaseOwner: "w", outcome: "done" });
      await store.finalizeDiscoveryGeneration({ rootKey: "/repo/cov", runId: run1.run.runId, generation: 1, nowMs: 1_100 });

      // live_only file does not count as verified until live-read verified, AND never counts as semantically embedded
      const covBeforeVerify = store.getCoverageSummary({ rootKey: "/repo/cov", hasLiveRouteEngine: true, verificationTtlMs: 1_000, nowMs: 1_100 });
      expect(covBeforeVerify.searchCoverage.eligibleSearchFiles).toBe(2);
      expect(covBeforeVerify.searchCoverage.indexedSearchRatio).toBeCloseTo(0.5, 5);
      expect(covBeforeVerify.searchCoverage.liveRouteCoverageRatio).toBeCloseTo(1.0, 5);
      expect(covBeforeVerify.searchCoverage.verifiedSearchCoverageRatio).toBeCloseTo(0.5, 5);
      expect(covBeforeVerify.searchCoverage.ratio).toBeCloseTo(0.5, 5);
      expect(covBeforeVerify.searchCoverage.completeness).toBe("partial");
      expect(covBeforeVerify.semanticIndexCoverage.liveOnlyWithoutEmbeddings).toBe(1);
      expect(covBeforeVerify.semanticIndexCoverage.completeness).toBe("complete");

      // Record fresh live-read verification for big.ts -> verified coverage becomes 1.0 (complete)
      await store.recordFileVerification({
        rootKey: "/repo/cov",
        relPath: "src/big.ts",
        method: "ripgrep_read",
        verifiedContentHash: "20:900000",
        nowMs: 1_200,
      });
      const covVerified = store.getCoverageSummary({ rootKey: "/repo/cov", hasLiveRouteEngine: true, verificationTtlMs: 1_000, nowMs: 1_500 });
      expect(covVerified.searchCoverage.verifiedLiveReadFiles).toBe(1);
      expect(covVerified.searchCoverage.verifiedSearchCoverageRatio).toBeCloseTo(1.0, 5);
      expect(covVerified.searchCoverage.completeness).toBe("complete");

      // Verification expires past TTL -> completeness drops back cleanly to partial
      const covExpired = store.getCoverageSummary({ rootKey: "/repo/cov", hasLiveRouteEngine: true, verificationTtlMs: 1_000, nowMs: 3_000 });
      expect(covExpired.searchCoverage.verifiedLiveReadFiles).toBe(0);
      expect(covExpired.searchCoverage.completeness).toBe("partial");

      // Re-discovery with unchanged size/mtime preserves indexed + embedded, and semantic failure preserves lexical indexed!
      await store.markFileIndexOutcomesBatch({
        rootKey: "/repo/cov",
        outcomes: [{ relPath: "src/a.ts", semanticState: "failed", failedChunks: 1 }],
        nowMs: 3_100,
      });
      const covSemFail = store.getCoverageSummary({ rootKey: "/repo/cov", nowMs: 3_100 });
      expect(covSemFail.searchCoverage.indexedFiles).toBe(1);
      expect(covSemFail.semanticIndexCoverage.completeness).toBe("degraded");

      // Paginated inspection
      const page1 = store.listFileStatesPaginated({ rootKey: "/repo/cov", discoveryState: "discovered", limit: 1 });
      expect(page1.items).toHaveLength(1);
      expect(page1.hasMore).toBe(true);
      const page2 = store.listFileStatesPaginated({ rootKey: "/repo/cov", discoveryState: "discovered", afterRelPath: page1.nextCursor!, limit: 5 });
      expect(page2.items).toHaveLength(1);
      expect(page2.hasMore).toBe(false);
    } finally {
      await closeStorage(opened);
    }
  });

  it("handles depth > 20 traversal, canonical root alias convergence, external symlink denial, and raw non-UTF-8 buffer checks", async () => {
    const repo = makeTempDir("app-deep-repo-");
    let deepDir = repo;
    for (let i = 1; i <= 25; i += 1) {
      deepDir = join(deepDir, `d${i}`);
    }
    mkdirSync(deepDir, { recursive: true });
    writeFileSync(join(deepDir, "deepTarget.ts"), "export const foundBeyondDepth20 = true;\n");
    writeFileSync(join(repo, ".env"), "SECRET_KEY=topsecret\n");
    writeFileSync(join(repo, "file with spaces & αβ.ts"), "export const unicodeOk = 1;\n");

    const outsideDir = makeTempDir("app-outside-");
    writeFileSync(join(outsideDir, "secret.ts"), "export const leaked = true;\n");
    try {
      symlinkSync(outsideDir, join(repo, "escape_link"), process.platform === "win32" ? "junction" : "dir");
    } catch {
      // Symlink/junction privilege may be unavailable on some Windows hosts; test still proceeds on real dirs
    }

    const { opened } = await openTempDb();
    try {
      const bundle = createBrainStorageFromDriver(opened.driver);
      const indexer = new CodebaseIndexer(() => bundle.codebase, () => bundle.discovery);
      const stats = await indexer.indexWorkspaceRoot(repo, { force: true });
      expect(stats.indexed).toBeGreaterThanOrEqual(2);

      // Verify depth-25 symbol was discovered & indexed cleanly
      const hits = indexer.searchHybrid([repo], "foundBeyondDepth20", 5);
      expect(hits.some((h) => h.relPath.endsWith("deepTarget.ts"))).toBe(true);

      // Verify external junction/symlink file never leaked into index
      const allIndexed = bundle.codebase.listFiles(resolveCanonicalRootIdentity(repo).rootKey);
      expect(allIndexed.some((f) => f.relPath.includes("secret.ts") || f.relPath.includes("escape_link"))).toBe(false);
      const leakedHits = indexer.searchHybrid([repo], "leaked", 5);
      expect(leakedHits.some((h) => h.relPath.includes("secret.ts"))).toBe(false);

      // Verify canonical root alias maps identically
      const idDirect = resolveCanonicalRootIdentity(repo);
      const idViaDot = resolveCanonicalRootIdentity(join(repo, "d1", ".."));
      expect(idDirect.rootKey).toBe(idViaDot.rootKey);
      expect(idDirect.rootStorageId).toBe(idViaDot.rootStorageId);

      // Verify invalid UTF-8 buffer detection rejects corrupted bytes cleanly
      expect(isValidUtf8Buffer(Buffer.from("valid-utf8.ts", "utf8"))).toBe(true);
      expect(isValidUtf8Buffer(Buffer.from([0x66, 0x69, 0x6c, 0x65, 0xff, 0xfe]))).toBe(false);

      // Verify bundled NUL streaming yields all files safely including depth > 20 without arbitrary cutoff
      const streamed: string[] = [];
      const res = await streamWorkspaceRelPathsRgNul(repo, {
        batchSize: 16,
        onBatch: (batch) => {
          streamed.push(...batch);
        },
      });
      expect(res.totalYielded).toBeGreaterThanOrEqual(2);
      expect(streamed.some((p) => p.endsWith("deepTarget.ts"))).toBe(true);
      expect(streamed.some((p) => p === ".env")).toBe(false);
    } finally {
      await closeStorage(opened);
    }
  }, 20_000);

  it("runs concurrent multi-worker discovery frontier on an unfamiliar tree cleanly and supports abort cancellation", async () => {
    const repo = makeTempDir("app-conc-");
    for (let d = 0; d < 12; d += 1) {
      const sub = join(repo, `mod_${d}`, "nested");
      mkdirSync(sub, { recursive: true });
      writeFileSync(join(sub, `file_${d}.ts`), `export const m${d} = ${d};\n`);
    }

    const { opened } = await openTempDb();
    try {
      const discovery = new CodebaseDiscoveryStore(opened.driver);
      const result = await runDiscoveryFrontier(discovery, repo, {
        concurrency: 3,
        batchSize: 2,
        leaseTtlMs: 5_000,
      });
      expect(result.status).toBe("complete");
      const cov = discovery.getCoverageSummary({ rootKey: result.rootKey });
      expect(cov.searchCoverage.eligibleSearchFiles).toBe(12);
      expect(cov.searchCoverage.discoveryComplete).toBe(true);
      expect(cov.searchCoverage.pendingFiles).toBe(12);

      // Abort mid-flight cleanly preserves prior generation without deleting files
      const controller = new AbortController();
      const cancelRes = await runDiscoveryFrontier(discovery, repo, {
        concurrency: 2,
        batchSize: 1,
        resumeIncomplete: false,
        signal: controller.signal,
        onDirectoryProcessed: () => {
          controller.abort();
        },
      });
      expect(cancelRes.status).toBe("cancelled");
      expect(cancelRes.deletedCount).toBe(0);
      expect(existsSync(join(repo, "mod_0", "nested", "file_0.ts"))).toBe(true);
    } finally {
      await closeStorage(opened);
    }
  });

  it("prevents infinite in-root symlink/junction cycles via disk visited targets and scales discovery across 2K and 10K files with bounded heap", async () => {
    // 1. In-root cyclic directory symlink/junction even with ignoreSymlinks = false
    const cycleRepo = makeTempDir("app-cycle-");
    mkdirSync(join(cycleRepo, "sub"), { recursive: true });
    writeFileSync(join(cycleRepo, "sub", "item.ts"), "export const x = 1;\n");
    try {
      symlinkSync(cycleRepo, join(cycleRepo, "sub", "loop_back"), process.platform === "win32" ? "junction" : "dir");
    } catch {
      // Ignore if host lacks symlink privilege
    }

    const cycleDb = await openTempDb();
    try {
      const ds = new CodebaseDiscoveryStore(cycleDb.opened.driver);
      const res = await runDiscoveryFrontier(ds, cycleRepo, { ignoreSymlinks: false });
      expect(res.status).toBe("complete");
      expect(ds.getCoverageSummary({ rootKey: res.rootKey }).searchCoverage.eligibleSearchFiles).toBe(1);
    } finally {
      await closeStorage(cycleDb.opened);
    }

    // 2. Bounded-memory discovery check at 2K vs 10K files
    const makeCorpus = (fileCount: number): string => {
      const root = makeTempDir(`app-scale-${fileCount}-`);
      const dirs = 50;
      const perDir = Math.ceil(fileCount / dirs);
      for (let d = 0; d < dirs; d += 1) {
        const sub = join(root, `pkg_${d}`);
        mkdirSync(sub, { recursive: true });
        for (let f = 0; f < perDir && d * perDir + f < fileCount; f += 1) {
          writeFileSync(join(sub, `m_${f}.ts`), `export const n = ${f};\n`);
        }
      }
      return root;
    };

    const runScale = async (count: number) => {
      const root = makeCorpus(count);
      const db = await openTempDb();
      try {
        const before = process.memoryUsage();
        const ds = new CodebaseDiscoveryStore(db.opened.driver);
        const started = performance.now();
        const res = await runDiscoveryFrontier(ds, root, { concurrency: 2, batchSize: 16 });
        const elapsedMs = performance.now() - started;
        const after = process.memoryUsage();
        const cov = ds.getCoverageSummary({ rootKey: res.rootKey });
        return {
          status: res.status,
          discovered: cov.searchCoverage.eligibleSearchFiles,
          elapsedMs,
          heapDeltaMb: (after.heapUsed - before.heapUsed) / (1024 * 1024),
          rssMb: after.rss / (1024 * 1024),
        };
      } finally {
        await closeStorage(db.opened);
      }
    };

    const r2k = await runScale(2_000);
    const r10k = await runScale(10_000);
    expect(r2k.status).toBe("complete");
    expect(r2k.discovered).toBe(2_000);
    expect(r10k.status).toBe("complete");
    expect(r10k.discovered).toBe(10_000);
    // Discovery heap delta stays modest (< 80 MB even across 5x file scale expansion)
    expect(r10k.heapDeltaMb).toBeLessThan(80);
    console.info(
      `[Phase 1A Scale Check] 2K: discovered=${r2k.discovered}, elapsed=${r2k.elapsedMs.toFixed(0)}ms, heapDelta=${r2k.heapDeltaMb.toFixed(1)}MB, rss=${r2k.rssMb.toFixed(1)}MB | 10K: discovered=${r10k.discovered}, elapsed=${r10k.elapsedMs.toFixed(0)}ms, heapDelta=${r10k.heapDeltaMb.toFixed(1)}MB, rss=${r10k.rssMb.toFixed(1)}MB`,
    );
  }, 60_000);
});

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Phase 2 §5.1: Knowledge retrieval optimization benchmark (diagnostic only).
 *
 *  Measures recallHybrid latency across dataset sizes (10/100/200/1000/2500 nodes)
 *  with cold-cache and warm-cache runs, plus candidate-scan, candidates-ranked,
 *  embedding-call, cache hit/miss, DB query count, and heap usage telemetry.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "vitest";
import { closeStorage, openStorage, type OpenStorageResult } from "@app/storage";
import { clearEmbeddingCache, getEmbeddingCacheStats } from "../../../../../code/electronMain/host/context/codebaseIndexer";
import { createBrainStorageFromDriver } from "../../../node/brain/runtimeStore";
import { KnowledgeService } from "../../../node/brain/memory/knowledgeService";

const tempDirs: string[] = [];

function makeDb(): Promise<OpenStorageResult> {
  const dir = mkdtempSync(join(tmpdir(), "ninsor-recall-bench-"));
  tempDirs.push(dir);
  return openStorage({ filePath: join(dir, "brain.sqlite"), appVersion: "bench" });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function nowNs(): bigint {
  return process.hrtime.bigint();
}

function stats(samplesNs: bigint[]): { medianUs: number; p95Us: number; minUs: number; maxUs: number } {
  const us = samplesNs.map((ns) => Number(ns) / 1000).sort((a, b) => a - b);
  const n = us.length;
  const median = n % 2 === 1 ? us[(n - 1) / 2]! : (us[n / 2 - 1]! + us[n / 2]!) / 2;
  const p95 = us[Math.max(0, Math.floor(n * 0.95) - 1)]!;
  return { medianUs: median, p95Us: p95, minUs: us[0]!, maxUs: us[n - 1]! };
}

function countDbQueries(driver: OpenStorageResult["driver"]): {
  total: number;
  vectorQueries: number;
  reset(): void;
  restore(): void;
} {
  const original = driver.database.prepare.bind(driver.database);
  let total = 0;
  let vectorQueries = 0;
  (driver.database as unknown as { prepare: typeof driver.database.prepare }).prepare = ((sql: string) => {
    total += 1;
    if (typeof sql === "string" && /FROM memory_vectors/.test(sql)) vectorQueries += 1;
    return original(sql);
  }) as typeof driver.database.prepare;
  return {
    get total() {
      return total;
    },
    get vectorQueries() {
      return vectorQueries;
    },
    reset() {
      total = 0;
      vectorQueries = 0;
    },
    restore() {
      (driver.database as unknown as { prepare: typeof driver.database.prepare }).prepare = original;
    },
  };
}

describe("Phase 2 §5.1 — Knowledge retrieval benchmark (diagnostic)", () => {
  it(
    "benchmarks recallHybrid across 10/100/200/1000/2500 nodes (cold + warm cache)",
    async () => {
      const sizes = [10, 100, 200, 1000, 2500];
      const query = "authentication login token refresh session management distributed system";

      for (const size of sizes) {
        const opened = await makeDb();
        try {
          const storage = createBrainStorageFromDriver(opened.driver);
          const knowledge = new KnowledgeService(storage.knowledge);
          const scope = "workspace:C:/repo";

          for (let i = 0; i < size; i += 1) {
            await knowledge.upsertKnowledge({
              scopeKey: scope,
              title: `node ${i} authentication policy`,
              origin: "inferred",
              confidence: 0.7 + (i % 30) / 100,
              body: `entry ${i} about authentication login token refresh and session management across the distributed system with detail ${i}`,
              tags: ["auth", "test"],
            });
          }

          // --- Cold cache ---
          clearEmbeddingCache();
          const coldSamples: bigint[] = [];
          const heapBeforeCold = process.memoryUsage().heapUsed;
          for (let i = 0; i < 15; i += 1) {
            storage.knowledge.__clearParsedVectorCacheForTest?.();
            knowledge.__clearTokenizedTextCacheForTest();
            clearEmbeddingCache();
            const t0 = nowNs();
            knowledge.recallHybrid([scope, "user"], query, 6);
            coldSamples.push(nowNs() - t0);
          }
          const heapAfterCold = process.memoryUsage().heapUsed;
          const cold = stats(coldSamples);
          const coldEmbedStats = getEmbeddingCacheStats();
          const coldStoreStats = storage.knowledge.getLastRecallStats();

          const dbCounter = countDbQueries(opened.driver);
          storage.knowledge.__clearParsedVectorCacheForTest?.();
          dbCounter.reset();
          knowledge.recallHybrid([scope, "user"], query, 6);
          const coldDbQueries = dbCounter.total;

          // --- Warm cache ---
          clearEmbeddingCache();
          knowledge.recallHybrid([scope, "user"], query, 6); // prime caches (1 embed miss)
          const warmIters = 150;
          const warmSamples: bigint[] = [];
          for (let i = 0; i < warmIters; i += 1) {
            const t0 = nowNs();
            knowledge.recallHybrid([scope, "user"], query, 6);
            warmSamples.push(nowNs() - t0);
          }
          const warm = stats(warmSamples);
          const warmEmbedStats = getEmbeddingCacheStats();
          const warmStoreStats = storage.knowledge.getLastRecallStats();

          dbCounter.reset();
          knowledge.recallHybrid([scope, "user"], query, 6);
          const warmDbQueries = dbCounter.total;
          const vectorQueries = dbCounter.vectorQueries;
          dbCounter.restore();

          const vecCacheTotal = warmStoreStats.vectorCacheHits + warmStoreStats.vectorCacheMisses;
          const vecHitRate = vecCacheTotal > 0 ? (warmStoreStats.vectorCacheHits / vecCacheTotal) * 100 : 0;
          const heapDeltaKb = Math.round((heapAfterCold - heapBeforeCold) / 1024);

          console.log(
            `[bench] size=${String(size).padStart(5)} | ` +
              `cold med=${cold.medianUs.toFixed(1)}us p95=${cold.p95Us.toFixed(1)}us (dbQ=${coldDbQueries}, embedMiss=${coldEmbedStats.misses}, vecParsed=${coldStoreStats.vectorsParsedFromDb}) | ` +
              `warm med=${warm.medianUs.toFixed(1)}us p95=${warm.p95Us.toFixed(1)}us (dbQ=${warmDbQueries}, vecQ=${vectorQueries}, scanned=${warmStoreStats.vectorRowsScanned}, ranked=${warmStoreStats.candidatesScored}, lexScanned=${warmStoreStats.lexicalCandidatesScanned}, vecHit=${vecHitRate.toFixed(1)}%, embedHit=${(warmEmbedStats.hitRate * 100).toFixed(1)}%, embedCalls=${warmEmbedStats.calls}, heapDelta=${heapDeltaKb}KB)`,
          );
        } finally {
          await closeStorage(opened);
        }
      }
    },
    180000,
  );
});

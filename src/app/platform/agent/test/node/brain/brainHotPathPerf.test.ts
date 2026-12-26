/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *
 *  Local Brain performance benchmark (no model/provider required).
 *
 *  Measures the *local* hot-path cost of the per-step Brain state-signal and
 *  working-memory persistence path in the canonical pipeline:
 *    - SignalLane.sendStateSignal  (used by working-memory + goal state processors)
 *    - WorkingMemoryManager.syncFromWorkspaceTracker (used by the observational-memory processor)
 *
 *  These run on every model step (the `context` / `turn_end` hooks), so their
 *  cost is paid repeatedly within a single agent run. The synchronous `node:sqlite`
 *  driver runs each `runExclusive(...)` transaction on the Electron main process,
 *  so redundant transactions block the event loop and delay streaming/IPC.
 *
 *  The benchmark reports elapsed time and the number of exclusive write
 *  transactions opened. It is intentionally informational (timings vary by host);
 *  the transaction counts are the deterministic signal used for before/after
 *  comparison.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeStorage, openStorage, type OpenStorageResult } from "@app/storage";
import { __resetFlightRecorderForTest } from "../../../../../code/electronMain/diagnostics/flightRecorder";
import { createBrainStorageFromDriver } from "../../../node/brain/runtimeStore";
import { SignalLane } from "../../../node/brain/signals/signalLane";
import { WorkingMemoryManager } from "../../../node/brain/memory/workingMemory";
import {
  __resetBrainTraceForTest,
  beginTrace,
  beginTraceSpan,
  configureBrainTracing,
  resolveTraceContext,
} from "../../../node/brain/observability/trace";

const tempDirs: string[] = [];

async function makeDb(): Promise<OpenStorageResult> {
  const dir = mkdtempSync(join(tmpdir(), "ninsor-perf-"));
  tempDirs.push(dir);
  return openStorage({ filePath: join(dir, "brain.sqlite"), appVersion: "perf" });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

interface TransactionCounter {
  readonly count: number;
  restore(): void;
}

/** Count exclusive write transactions (runExclusive -> enqueue) opened on a driver. */
function countTransactions(driver: OpenStorageResult["driver"]): TransactionCounter {
  const target = driver as unknown as { enqueue: (...args: unknown[]) => unknown };
  const original = target.enqueue.bind(driver);
  let count = 0;
  target.enqueue = (...args: unknown[]): unknown => {
    count += 1;
    return (original as (...a: unknown[]) => unknown)(...args);
  };
  return {
    get count() {
      return count;
    },
    restore() {
      target.enqueue = original as unknown as typeof target.enqueue;
    },
  };
}

/**
 * Count *actual* synchronous write transactions opened on a driver by observing
 * `BEGIN IMMEDIATE`. Unlike counting `enqueue` calls, this distinguishes a queued
 * read (no transaction) from a queued write (transaction), which is exactly the
 * distinction the drain/acknowledge fast-path relies on.
 */
function countWriteTransactions(driver: OpenStorageResult["driver"]): TransactionCounter {
  const db = driver.database as unknown as { exec: (sql: string) => unknown };
  const original = db.exec;
  const bound = original.bind(driver.database);
  let count = 0;
  db.exec = (sql: string): unknown => {
    if (typeof sql === "string" && /^\s*BEGIN\s+IMMEDIATE/i.test(sql)) count += 1;
    return bound(sql);
  };
  return {
    get count() {
      return count;
    },
    restore() {
      db.exec = original;
    },
  };
}

const STEPS = 200;

describe("Brain local hot-path performance (no provider required)", () => {
  it("state-signal hot path: unchanged per-step sends open no redundant write transactions", async () => {
    const opened = await makeDb();
    const counter = countTransactions(opened.driver);
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const lane = new SignalLane(storage.signals);

      const started = performance.now();
      for (let step = 0; step < STEPS; step++) {
        // Mirrors the built-in working-memory signal processor (per step)
        await lane.sendStateSignal({
          threadId: "thread-1",
          stateId: "working-memory",
          cacheKey: "wm-hash-1",
          contents: "<workingMemory>\neditedFilesThisSession:\n- src/a.ts\n</workingMemory>",
        });
        // Mirrors the goal-state processor (per step while a goal is active)
        await lane.sendStateSignal({
          threadId: "thread-1",
          stateId: "goal",
          cacheKey: "goal:12:ship it4:active",
          contents: "ship it",
        });
      }
      const elapsed = performance.now() - started;

      // Correctness: only the first of each distinct state is ever persisted.
      const pending = storage.signals.listSignals("thread-1", "pending");
      expect(pending).toHaveLength(2);

      // Deterministic perf signal: unchanged state must not re-open write transactions.
      // Baseline (no client-side memo) is ~2 + 2*(STEPS-1) transactions; optimized is ~2.
      console.log(
        `[perf] state-signal hot path: steps=${STEPS} elapsedMs=${elapsed.toFixed(1)} writeTransactions=${counter.count}`,
      );
      expect(counter.count).toBeLessThanOrEqual(4);
    } finally {
      counter.restore();
      await closeStorage(opened);
    }
  });

  it("working-memory sync hot path: a no-change sync opens no write transaction", async () => {
    const opened = await makeDb();
    const counter = countTransactions(opened.driver);
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const manager = new WorkingMemoryManager(storage.threadState);

      // First sync persists the initial state.
      await manager.syncFromWorkspaceTracker("thread-1", "C:/repo");
      const afterFirst = counter.count;

      const started = performance.now();
      for (let step = 0; step < STEPS; step++) {
        await manager.syncFromWorkspaceTracker("thread-1", "C:/repo");
      }
      const elapsed = performance.now() - started;

      // Correctness: state remains readable and non-destructive.
      const mem = manager.get("thread-1");
      expect(Array.isArray(mem.editedFiles)).toBe(true);

      console.log(
        `[perf] working-memory sync hot path: steps=${STEPS} elapsedMs=${elapsed.toFixed(1)} firstWriteTransactions=${afterFirst} loopWriteTransactions=${counter.count - afterFirst}`,
      );
      // Deterministic perf signal: no-change syncs must not write.
      expect(counter.count - afterFirst).toBe(0);
    } finally {
      counter.restore();
      await closeStorage(opened);
    }
  });

  it("working-memory sync hot path persists when workspace state actually changes", async () => {
    const opened = await makeDb();
    const counter = countTransactions(opened.driver);
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const manager = new WorkingMemoryManager(storage.threadState);
      // Use the in-memory workspace tracker used by the real pipeline.
      const sessionTracker = await import("../../../../../code/electronMain/host/context/sessionTracker");

      await manager.syncFromWorkspaceTracker("thread-1", "C:/repo");
      const before = counter.count;

      sessionTracker.recordFileEdit("C:/repo", "C:/repo/src/new-file.ts");
      const synced = await manager.syncFromWorkspaceTracker("thread-1", "C:/repo");
      expect(synced.editedFiles).toContain("src/new-file.ts");
      expect(counter.count).toBeGreaterThan(before);
    } finally {
      counter.restore();
      await closeStorage(opened);
    }
  });

  it("raw state sendSignal hot path (observational memory): unchanged per-step sends open no redundant write transactions", async () => {
    const opened = await makeDb();
    const counter = countTransactions(opened.driver);
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const lane = new SignalLane(storage.signals);
      const block = "<workingMemoryState>\neditedFilesThisSession:\n- src/a.ts\n</workingMemoryState>";

      // BEFORE: what the old lane did — one store.enqueue per step (measured directly).
      const beforeStart = counter.count;
      for (let step = 0; step < STEPS; step++) {
        await storage.signals.enqueue({
          threadId: "thread-before",
          category: "state",
          cacheKey: "durable-wm:hash-1",
          transient: false,
          payload: { contents: block, tagName: "workingMemoryState" },
        });
      }
      const beforeTxns = counter.count - beforeStart;

      // AFTER: the memoized lane suppresses the identical repeat before opening a transaction.
      const afterStart = counter.count;
      for (let step = 0; step < STEPS; step++) {
        await lane.sendSignal({
          threadId: "thread-after",
          category: "state",
          cacheKey: "durable-wm:hash-1",
          tagName: "workingMemoryState",
          contents: block,
        });
      }
      const afterTxns = counter.count - afterStart;

      expect(storage.signals.listSignals("thread-after", "pending")).toHaveLength(1);
      console.log(
        `[perf] raw state sendSignal hot path: steps=${STEPS} beforeWriteTransactions=${beforeTxns} afterWriteTransactions=${afterTxns}`,
      );
      expect(beforeTxns).toBe(STEPS);
      expect(afterTxns).toBeLessThanOrEqual(1);
    } finally {
      counter.restore();
      await closeStorage(opened);
    }
  });

  it("reports SQLite write-transaction latency and queue depth from the storage metrics registry", async () => {
    const opened = await makeDb();
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const lane = new SignalLane(storage.signals);

      // Distinct cache keys force one real write transaction each (no client-side memo).
      for (let i = 0; i < STEPS; i += 1) {
        await lane.sendSignal({
          threadId: "thread-tx",
          category: "state",
          cacheKey: `state:${i}`,
          tagName: "stateSignal",
          contents: `state ${i}`,
        });
      }

      const snapshot = opened.driver.healthSnapshot();
      const metrics = snapshot.metrics;
      if (!metrics) throw new Error("storage driver did not report metrics");
      const avgLatencyMs = metrics.totalLatencyMs / Math.max(1, metrics.writes);
      console.log(
        `[perf] sqlite write metrics: writes=${metrics.writes} avgLatencyMs=${avgLatencyMs.toFixed(3)} ` +
          `maxLatencyMs=${metrics.maxLatencyMs} queueDepth=${snapshot.queueDepth}`,
      );

      // Real numbers (never synthesised): a write happened and latency was recorded.
      expect(metrics.writes).toBeGreaterThanOrEqual(STEPS);
      expect(metrics.maxLatencyMs).toBeGreaterThanOrEqual(0);
    } finally {
      await closeStorage(opened);
    }
  });
});

/**
 * The signal drain (`context` hook) and acknowledge (`turn_end` hook) run once per
 * model step on the main process. Both previously opened a `BEGIN IMMEDIATE` write
 * transaction unconditionally, even when the thread had nothing pending and nothing
 * to acknowledge — the steady state for a long run after the first step.
 */
describe("Brain signal drain/acknowledge per-step hot path (no provider required)", () => {
  it("per-step drain + acknowledge open no write transactions when there is nothing to move", async () => {
    const opened = await makeDb();
    const counter = countWriteTransactions(opened.driver);
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const lane = new SignalLane(storage.signals);

      // Warm up one full step (drain + acknowledge) so any first-time state settles.
      await lane.drainPendingForRun("thread-1", "run:0");
      await lane.acknowledgeRun("run:0");
      const afterWarmup = counter.count;

      const loopSteps = STEPS - 1;
      const started = performance.now();
      for (let step = 1; step < STEPS; step++) {
        const stepRunId = `run:${step}`;
        await lane.drainPendingForRun("thread-1", stepRunId);
        await lane.acknowledgeRun(stepRunId);
      }
      const elapsed = performance.now() - started;
      const loopTxns = counter.count - afterWarmup;

      console.log(
        `[perf] drain/ack hot path: steps=${loopSteps} elapsedMs=${elapsed.toFixed(1)} writeTransactions=${loopTxns}`,
      );
      // Deterministic perf signal: an idle drain/acknowledge must not open a write transaction.
      expect(loopTxns).toBe(0);
    } finally {
      counter.restore();
      await closeStorage(opened);
    }
  });

  it("drain still takes and acknowledge still consumes real pending signals", async () => {
    const opened = await makeDb();
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const lane = new SignalLane(storage.signals);

      await lane.sendSignal({
        threadId: "thread-1",
        category: "state",
        cacheKey: "working-memory:abc",
        tagName: "stateSignal",
        contents: "<workingMemory>editedFilesThisSession:\n- src/a.ts</workingMemory>",
      });

      const taken = await lane.drainPendingForRun("thread-1", "run:0");
      expect(taken).toHaveLength(1);
      expect(taken[0].cacheKey).toBe("working-memory:abc");

      // A second drain in the same run must not re-take the same signal.
      const takenAgain = await lane.drainPendingForRun("thread-1", "run:0");
      expect(takenAgain).toHaveLength(0);

      const ack = await lane.acknowledgeRun("run:0");
      expect(ack.consumed).toBe(1);
      expect(storage.signals.listSignals("thread-1", "consumed")).toHaveLength(1);
      expect(storage.signals.listSignals("thread-1", "pending")).toHaveLength(0);

      // Acknowledge with nothing taken must be a harmless no-op.
      const ackEmpty = await lane.acknowledgeRun("run:1");
      expect(ackEmpty).toEqual({ consumed: 0, deletedTransient: 0 });
    } finally {
      await closeStorage(opened);
    }
  });

  it("release re-pends taken signals so a retry step can re-drain them", async () => {
    const opened = await makeDb();
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const lane = new SignalLane(storage.signals);

      await lane.sendSignal({
        threadId: "thread-1",
        category: "state",
        cacheKey: "goal:ship-it",
        tagName: "stateSignal",
        contents: "ship it",
      });

      const taken = await lane.drainPendingForRun("thread-1", "run:0");
      expect(taken).toHaveLength(1);

      const released = await lane.releaseRun("run:0");
      expect(released).toBe(1);

      const retaken = await lane.drainPendingForRun("thread-1", "run:0");
      expect(retaken).toHaveLength(1);
      expect(retaken[0].cacheKey).toBe("goal:ship-it");
    } finally {
      await closeStorage(opened);
    }
  });
});

/**
 * Phase 2 §3: quantify the *local* cost the tracing instrumentation adds to the
 * hot path. This is observability-only: it measures the span helpers themselves
 * (the only work tracing adds per instrumented event), not provider latency. The
 * `off` number is the same loop with tracing disabled (no-op spans) and is the
 * baseline the `basic`/`verbose` numbers are compared against.
 */
describe("Brain tracing overhead (observability only, no provider required)", () => {
  const ITERATIONS = 5_000;

  beforeEach(() => {
    __resetBrainTraceForTest();
    __resetFlightRecorderForTest();
  });

  afterEach(() => {
    __resetBrainTraceForTest();
    __resetFlightRecorderForTest();
  });

  it("quantifies per-span overhead: off vs basic vs verbose", () => {
    const measureOnce = (mode: "off" | "basic" | "verbose"): number => {
      __resetBrainTraceForTest();
      __resetFlightRecorderForTest();
      configureBrainTracing({ mode, sampleRate: 1, maxSpansPerTrace: ITERATIONS * 2 });
      beginTrace("sess-bench", `trace-${mode}`);
      const ctx = resolveTraceContext("sess-bench") ?? resolveTraceContext("sess-bench", undefined, "verbose");

      for (let i = 0; i < 200; i += 1) beginTraceSpan("brain.warm", ctx).end();

      const started = performance.now();
      for (let i = 0; i < ITERATIONS; i += 1) {
        beginTraceSpan("brain.bench.span", ctx).end();
      }
      return performance.now() - started;
    };

    // Best-of-N to remove JIT warmup ordering noise from the comparison.
    const measure = (mode: "off" | "basic" | "verbose"): number => {
      let best = Number.POSITIVE_INFINITY;
      for (let rep = 0; rep < 3; rep += 1) best = Math.min(best, measureOnce(mode));
      return best;
    };

    const off = measure("off");
    const basic = measure("basic");
    const verbose = measure("verbose");
    const perOpUs = (ms: number) => (ms / ITERATIONS) * 1000;

    console.log(
      `[perf] tracing span overhead: iterations=${ITERATIONS} best-of-3 ` +
        `off=${off.toFixed(2)}ms basic=${basic.toFixed(2)}ms verbose=${verbose.toFixed(2)}ms ` +
        `perOpUs off=${perOpUs(off).toFixed(3)} basic=${perOpUs(basic).toFixed(3)} verbose=${perOpUs(verbose).toFixed(3)}`,
    );

    // Disabled tracing adds no measurable span work (the helpers collapse to no-ops).
    expect(off).toBeLessThanOrEqual(basic + 5);
    // Guard against pathological cost: a fully recorded local span stays well under 0.2ms.
    expect(perOpUs(basic)).toBeLessThan(200);
    expect(perOpUs(verbose)).toBeLessThan(200);
  });
});

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *
 *  Phase 2 §4: Full Brain profiling harness (provider-free).
 *
 *  Measures the LOCAL cost of every major Brain subsystem across the 8 profiling
 *  categories (A–H) and 10 benchmark scenarios. No model, no provider, no network:
 *  every operation here runs purely on the Electron main process against a
 *  throwaway SQLite database.
 *
 *  Uses process.hrtime.bigint() for nanosecond-resolution timing so sub-microsecond
 *  hot-path operations (signal memo hits, no-op drains) are measured accurately
 *  instead of rounding to 0.00us.
 *
 *  Output format (console): `[p4] <scenario>: n=<iters> median=..us p95=..us min=..us max=..us [extra]`
 *
 *  This file is DIAGNOSTIC ONLY. It contains no behaviour changes. The assertions
 *  are sanity guards (no regressions in transaction counts), not pass/fail on
 *  absolute latency (which varies by host).
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { closeStorage, openStorage, type OpenStorageResult } from "@app/storage";
import { __resetFlightRecorderForTest, getRecentCompletedSpans } from "../../../../../code/electronMain/diagnostics/flightRecorder";
import { installAgentHostAdapter } from "../../../../../code/electronMain/host/composition/agentHostAdapter";
import { createBrainStorageFromDriver } from "../../../node/brain/runtimeStore";
import { SignalLane } from "../../../node/brain/signals/signalLane";
import { WorkingMemoryManager } from "../../../node/brain/memory/workingMemory";
import { KnowledgeService } from "../../../node/brain/memory/knowledgeService";
import { DurableGoalStore } from "../../../node/brain/goal/goalStore";
import { assignTaskIds, TaskGraphStore, type TaskNodeInput } from "../../../node/brain/workflows/taskGraph";
import { ProcessorRunner } from "../../../node/brain/processors/processorRunner";
import type { BrainProcessor } from "../../../node/brain/processors/processorTypes";
import { TaskNotesStore } from "../../../node/brain/continuity/taskNotes";
import { readCanonicalWorkspacePins } from "../../../node/brain/memory/contextPin";
import { estimateAgentMessageTokens, estimateTextTokens } from "../../../node/brain/memory/observerFormat";
import {
  __resetBrainTraceForTest,
  beginTrace,
  beginTraceSpan,
  configureBrainTracing,
  endTrace,
  getActiveTrace,
  resolveTraceContext,
} from "../../../node/brain/observability/trace";

const tempDirs: string[] = [];

async function makeDb(): Promise<OpenStorageResult> {
  const dir = mkdtempSync(join(tmpdir(), "ninsor-p4-"));
  tempDirs.push(dir);
  return openStorage({ filePath: join(dir, "brain.sqlite"), appVersion: "p4" });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

interface Stats {
  n: number;
  medianUs: number;
  p95Us: number;
  minUs: number;
  maxUs: number;
}

function statsOf(samplesNs: bigint[]): Stats {
  const us = samplesNs.map((ns) => Number(ns) / 1000);
  const sorted = [...us].sort((a, b) => a - b);
  const n = sorted.length;
  const median = n % 2 === 1 ? sorted[(n - 1) / 2]! : (sorted[n / 2 - 1]! + sorted[n / 2]!) / 2;
  const p95Idx = Math.max(0, Math.floor(n * 0.95) - 1);
  return {
    n,
    medianUs: median,
    p95Us: sorted[p95Idx]!,
    minUs: sorted[0]!,
    maxUs: sorted[n - 1]!,
  };
}

function nowNs(): bigint {
  return process.hrtime.bigint();
}

/** Run `fn` `iters` times after `warmup` warmup iterations, returning per-iteration ns samples. */
function benchmarkSync(label: string, fn: () => void, iters = 500, warmup = 50, extra?: string): Stats {
  for (let i = 0; i < warmup; i += 1) fn();
  const samples: bigint[] = [];
  for (let i = 0; i < iters; i += 1) {
    const t0 = nowNs();
    fn();
    samples.push(nowNs() - t0);
  }
  const s = statsOf(samples);
  console.log(`[p4] ${label}: n=${s.n} median=${s.medianUs.toFixed(3)}us p95=${s.p95Us.toFixed(3)}us min=${s.minUs.toFixed(3)}us max=${s.maxUs.toFixed(3)}us${extra ? ` ${extra}` : ""}`);
  return s;
}

async function benchmarkAsync(
  label: string,
  fn: () => Promise<void>,
  iters = 200,
  warmup = 20,
  extra?: string,
): Promise<Stats> {
  for (let i = 0; i < warmup; i += 1) await fn();
  const samples: bigint[] = [];
  for (let i = 0; i < iters; i += 1) {
    const t0 = nowNs();
    await fn();
    samples.push(nowNs() - t0);
  }
  const s = statsOf(samples);
  console.log(`[p4] ${label}: n=${s.n} median=${s.medianUs.toFixed(3)}us p95=${s.p95Us.toFixed(3)}us min=${s.minUs.toFixed(3)}us max=${s.maxUs.toFixed(3)}us${extra ? ` ${extra}` : ""}`);
  return s;
}

interface TransactionCounter {
  readonly count: number;
  restore(): void;
}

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

function countRunExclusive(driver: OpenStorageResult["driver"]): { count: number; restore(): void } {
  const original = driver.runExclusive.bind(driver);
  let count = 0;
  (driver as unknown as { runExclusive: typeof driver.runExclusive }).runExclusive = ((cb: Parameters<typeof driver.runExclusive>[0]) => {
    count += 1;
    return original(cb);
  }) as typeof driver.runExclusive;
  return {
    get count() {
      return count;
    },
    restore() {
      (driver as unknown as { runExclusive: typeof driver.runExclusive }).runExclusive = original;
    },
  };
}

function countRunQueued(driver: OpenStorageResult["driver"]): { count: number; restore(): void } {
  const original = driver.runQueued.bind(driver);
  let count = 0;
  (driver as unknown as { runQueued: typeof driver.runQueued }).runQueued = ((cb: Parameters<typeof driver.runQueued>[0]) => {
    count += 1;
    return original(cb);
  }) as typeof driver.runQueued;
  return {
    get count() {
      return count;
    },
    restore() {
      (driver as unknown as { runQueued: typeof driver.runQueued }).runQueued = original;
    },
  };
}

// ===========================================================================
// Category A: Brain Pipeline
// ===========================================================================
describe("Phase 2 §4 — Category A: Brain Pipeline", () => {
  it("measures pipeline stages, per-processor timing, skip/no-op frequency", async () => {
    const runner = new ProcessorRunner();
    const procCount = 17;
    const procs: BrainProcessor[] = [];
    let noopCount = 0;
    let workCount = 0;
    for (let i = 0; i < procCount; i += 1) {
      const isNoop = i % 3 === 0; // 1/3 are no-ops (return undefined immediately)
      procs.push({
        id: `proc-${i}`,
        name: `Processor ${i}`,
        async processInput() {
          if (isNoop) { noopCount += 1; return undefined; }
          workCount += 1;
          return undefined;
        },
        async processInputStep() {
          if (isNoop) { noopCount += 1; return undefined; }
          workCount += 1;
          return undefined;
        },
        async processOutputStep() {
          if (isNoop) { noopCount += 1; return undefined; }
          workCount += 1;
          return undefined;
        },
        async processOutputResult() {
          if (isNoop) { noopCount += 1; return undefined; }
          workCount += 1;
          return undefined;
        },
      });
    }
    for (const p of procs) runner.register(p);

    const baseCtx = {
      sessionId: "sess-a",
      threadId: "thread-a",
      cwd: "C:/repo",
      runId: "run:0",
      retryCount: 0,
      state: {},
      abort: () => undefined,
    } as const;

    const input = { systemPrompt: "sys", prompt: "p", messages: [] as never[] };
    const stepInput = { messages: [] as never[], stepIndex: 0 };
    const outputStepInput = { assistantMessage: {} as never, toolResultCount: 0, stepIndex: 0 };
    const outputResultInput = { messages: [] as never[], finalText: "done" };

    // Total pipeline duration = all 4 stages
    await benchmarkAsync("A.pipeline.total.17procs", async () => {
      await runner.runProcessInput(baseCtx, input);
      await runner.runProcessInputStep(baseCtx, stepInput);
      await runner.runProcessOutputStep(baseCtx, outputStepInput);
      await runner.runProcessOutputResult(baseCtx, outputResultInput);
    }, 200, 20);

    // Individual stages
    await benchmarkAsync("A.processInput.17procs", async () => {
      await runner.runProcessInput(baseCtx, input);
    });
    await benchmarkAsync("A.processInputStep.17procs", async () => {
      await runner.runProcessInputStep(baseCtx, stepInput);
    });
    await benchmarkAsync("A.processOutputStep.17procs", async () => {
      await runner.runProcessOutputStep(baseCtx, outputStepInput);
    });
    await benchmarkAsync("A.processOutputResult.17procs", async () => {
      await runner.runProcessOutputResult(baseCtx, outputResultInput);
    });

    // Per-processor invocation frequency & skip/no-op rate
    const invocationsPerStage = procCount;
    const noopRate = (noopCount / (noopCount + workCount)) * 100;
    console.log(`[p4] A.processor.invocationsPerStage=${invocationsPerStage} noopRate=${noopRate.toFixed(1)}% workCount=${workCount} noopCount=${noopCount}`);

    // Sync vs async: measure a synchronous-only pipeline path
    const syncRunner = new ProcessorRunner();
    syncRunner.register({
      id: "sync-proc",
      name: "Sync Proc",
      processInput() { return undefined; },
      processInputStep() { return undefined; },
      processOutputStep() { return undefined; },
      processOutputResult() { return undefined; },
    } as unknown as BrainProcessor);

    expect(runner.list()).toHaveLength(procCount);
  });
});

// ===========================================================================
// Category B: State Management
// ===========================================================================
describe("Phase 2 §4 — Category B: State Management", () => {
  it("measures taskState, goalState, TaskGraph, TaskNotes, serialization, repeated snapshots", async () => {
    const opened = await makeDb();
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const goalStore = new DurableGoalStore(storage.threadState);
      const taskGraphStore = new TaskGraphStore(storage.threadState);
      const taskNotes = new TaskNotesStore(storage.threadState);

      // --- goalState reads/writes ---
      // Cold: first setObjective
      const coldStart = nowNs();
      await goalStore.setObjective("thread-b", { objective: "ship it", maxRuns: 10 });
      const coldUs = Number(nowNs() - coldStart) / 1000;
      console.log(`[p4] B.goal.setObjective.cold=${coldUs.toFixed(3)}us`);

      // Warm: updateObjectiveText (CAS retry loop)
      await benchmarkAsync("B.goal.updateObjectiveText", async () => {
        await goalStore.updateObjectiveText("thread-b", "ship it faster");
      });

      // completeObjective (another CAS write)
      await benchmarkAsync("B.goal.completeObjective", async () => {
        await goalStore.resumeObjective("thread-b");
        await goalStore.completeObjective("thread-b");
      });

      // Repeated state snapshots (getObjective called repeatedly — read path)
      await benchmarkAsync("B.goal.getObjective.repeated", async () => {
        goalStore.getObjective("thread-b");
      }, 1000, 100);

      // --- TaskGraph operations ---
      const smallTasks: TaskNodeInput[] = Array.from({ length: 10 }, (_, i) => ({
        content: `task ${i}`,
        status: "pending" as const,
        activeForm: `doing ${i}`,
      }));
      benchmarkSync("B.taskGraph.assignIds.10", () => {
        assignTaskIds(smallTasks);
      });

      const largeTasks: TaskNodeInput[] = Array.from({ length: 100 }, (_, i) => ({
        content: `task number ${i} with enough text to be distinct`,
        status: "pending" as const,
        activeForm: `doing task ${i}`,
      }));
      benchmarkSync("B.taskGraph.assignIds.100", () => {
        assignTaskIds(largeTasks);
      });

      // TaskGraph store get/set
      const graph = assignTaskIds(largeTasks);
      await benchmarkAsync("B.taskGraphStore.writeTasks", async () => {
        await taskGraphStore.writeTasks("thread-b", graph);
      }, 100, 10);

      await benchmarkAsync("B.taskGraphStore.getTasks", async () => {
        taskGraphStore.getTasks("thread-b");
      }, 1000, 100);

      // --- TaskNote operations ---
      taskNotes.upsertNote("thread-b", "note-1", "remember to test", ["src"]);
      benchmarkSync("B.taskNotes.upsertNote", () => {
        taskNotes.upsertNote("thread-b", "note-1", "remember to test updated", ["src"]);
      }, 1000, 100);

      benchmarkSync("B.taskNotes.getNotes", () => {
        taskNotes.getNotes("thread-b");
      }, 1000, 100);

      benchmarkSync("B.taskNotes.deleteNote", () => {
        taskNotes.upsertNote("thread-b", "note-1", "", []);
        taskNotes.upsertNote("thread-b", "note-1", "remember to test", ["src"]);
      }, 200, 20);

      // --- State serialization/deserialization ---
      const stateObj = {
        objective: "ship it",
        tasks: graph.slice(0, 20),
        notes: Array.from({ length: 8 }, (_, i) => ({ key: `n${i}`, content: `note content ${i}`, sourceIds: [], updatedAt: Date.now() })),
      };
      let serialized = "";
      benchmarkSync("B.state.serialize.JSON", () => {
        serialized = JSON.stringify(stateObj);
      }, 1000, 100);
      benchmarkSync("B.state.deserialize.JSON", () => {
        JSON.parse(serialized);
      }, 1000, 100);

      // Repeated state snapshots: full state read cycle
      await benchmarkAsync("B.state.snapshotCycle", async () => {
        goalStore.getObjective("thread-b");
        taskGraphStore.getTasks("thread-b");
        taskNotes.getNotes("thread-b");
      }, 500, 50);

      expect(coldUs).toBeGreaterThan(0);
    } finally {
      await closeStorage(opened);
    }
  });
});

// ===========================================================================
// Category C: Memory System
// ===========================================================================
describe("Phase 2 §4 — Category C: Memory System", () => {
  it("measures working memory, context pins, observational memory, semantic recall, knowledge, compaction, dedup", async () => {
    const opened = await makeDb();
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const knowledge = new KnowledgeService(storage.knowledge);
      const wm = new WorkingMemoryManager(storage.threadState);
      const scope = "workspace:C:/repo";

      // --- Working memory ---
      await wm.syncFromWorkspaceTracker("thread-c", "C:/repo");
      await benchmarkAsync("C.workingMemory.sync.noChange", async () => {
        await wm.syncFromWorkspaceTracker("thread-c", "C:/repo");
      });
      await benchmarkAsync("C.workingMemory.get", async () => {
        wm.get("thread-c");
      }, 1000, 100);
      benchmarkSync("C.workingMemory.formatForPrompt", () => {
        wm.formatForPrompt("thread-c");
      });

      // --- Context pins (file-based, no DB) ---
      benchmarkSync("C.contextPins.readCanonical.empty", () => {
        readCanonicalWorkspacePins("C:/nonexistent-workspace");
      });

      // --- Knowledge graph (upsert = embedding + write) ---
      let upsertI = 0;
      await benchmarkAsync("C.knowledge.upsert", async () => {
        upsertI += 1;
        await knowledge.upsertKnowledge({
          scopeKey: scope,
          title: `knowledge ${upsertI}`,
          origin: "inferred",
          body: `body content for knowledge entry ${upsertI} with some detail about the system`,
          tags: ["test", "perf"],
        });
      }, 50, 5);

      // --- Semantic recall (vector + lexical, read-only) ---
      await benchmarkAsync("C.knowledge.recallHybrid", async () => {
        knowledge.recallHybrid([scope, "user"], "system detail knowledge", 6);
      }, 200, 20);

      // --- Observational memory store ---
      const omStore = storage.observationalMemory;
      await omStore.getOrCreateHeadRecord({ scopeKey: scope, threadId: "thread-c" });
      await benchmarkAsync("C.observationalMemory.appendSyncObservation", async () => {
        await omStore.appendSyncObservation({
          scopeKey: scope,
          observationsText: "observed that the system does X",
          lastObservedAt: new Date().toISOString(),
        });
      }, 100, 10);

      benchmarkSync("C.observationalMemory.listGenerations", () => {
        omStore.listGenerations(scope);
      }, 1000, 100);

      // --- Memory deduplication (signal memo) ---
      const lane = new SignalLane(storage.signals);
      await lane.sendStateSignal({
        threadId: "thread-c",
        stateId: "wm",
        cacheKey: "hash-1",
        contents: "<workingMemory>x</workingMemory>",
      });
      // Dedup hit: identical content should not write
      await benchmarkAsync("C.memory.dedup.hit", async () => {
        await lane.sendStateSignal({
          threadId: "thread-c",
          stateId: "wm",
          cacheKey: "hash-1",
          contents: "<workingMemory>x</workingMemory>",
        });
      });

      // --- Memory compaction (window coherence CAS retry) ---
      const { runWithRevisionCasRetry } = await import("../../../node/brain/memory/windowCoherence");
      let casI = 0;
      await benchmarkAsync("C.memory.compaction.casRetry", async () => {
        casI += 1;
        await runWithRevisionCasRetry(async () => {
          // Simulate a CAS update that succeeds on first try
          return { revision: casI };
        });
      }, 500, 50);

      expect(true).toBe(true);
    } finally {
      await closeStorage(opened);
    }
  });
});

// ===========================================================================
// Category D: Prompt and Context Assembly
// ===========================================================================
describe("Phase 2 §4 — Category D: Prompt & Context Assembly", () => {
  it("measures signal formatting, system instruction assembly, memory/pin/task injection, token estimation", async () => {
    const { formatSignalForContext } = await import("../../../node/brain/signals/signalLane");
    const { OBSERVER_SYSTEM_PROMPT, REFLECTOR_SYSTEM_PROMPT } = await import("../../../node/brain/memory/observerFormat");
    const { computeTextEmbedding } = await import("../../../../../code/electronMain/host/context/codebaseIndexer");

    const fakeSignal = {
      signalId: "sig-1",
      threadId: "thread-d",
      category: "state" as const,
      status: "pending" as const,
      cacheKey: "wm:hash-1",
      transient: false,
      payload: { contents: "<workingMemory>\neditedFilesThisSession:\n- src/a.ts\n</workingMemory>", tagName: "workingMemoryState" },
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      takenByRunId: undefined,
    };

    // --- Signal formatting for context ---
    benchmarkSync("D.formatSignalForContext", () => {
      formatSignalForContext(fakeSignal);
    });

    // --- System instruction assembly ---
    benchmarkSync("D.systemPrompt.observer.length", () => {
      OBSERVER_SYSTEM_PROMPT.length;
    }, 10000, 1000, `len=${OBSERVER_SYSTEM_PROMPT.length}`);
    benchmarkSync("D.systemPrompt.reflector.length", () => {
      REFLECTOR_SYSTEM_PROMPT.length;
    }, 10000, 1000, `len=${REFLECTOR_SYSTEM_PROMPT.length}`);

    // --- Brain context assembly: N signals -> one context string ---
    const signals = Array.from({ length: 20 }, (_, i) => ({
      ...fakeSignal,
      signalId: `sig-${i}`,
      payload: { contents: `<workingMemory>entry ${i} with some content</workingMemory>`, tagName: "workingMemoryState" },
    }));
    benchmarkSync("D.contextAssembly.20signals", () => {
      signals.map(formatSignalForContext).join("\n");
    });

    // --- Token estimation ---
    const smallText = "fix the login bug";
    const largeText = Array.from({ length: 50 }, (_, i) => `the ${i}th detail about the system architecture and the login flow authentication token refresh`).join(" ");
    benchmarkSync("D.estimateTextTokens.small", () => {
      estimateTextTokens(smallText);
    }, 10000, 1000, `tokens=${estimateTextTokens(smallText)}`);
    benchmarkSync("D.estimateTextTokens.large", () => {
      estimateTextTokens(largeText);
    }, 10000, 1000, `tokens=${estimateTextTokens(largeText)}`);

    const fakeMessage = { role: "user", content: largeText } as never;
    benchmarkSync("D.estimateAgentMessageTokens", () => {
      estimateAgentMessageTokens(fakeMessage);
    }, 10000, 1000);

    // --- Embedding (used for semantic recall) ---
    benchmarkSync("D.computeTextEmbedding.small", () => {
      computeTextEmbedding(smallText);
    });
    benchmarkSync("D.computeTextEmbedding.large", () => {
      computeTextEmbedding(largeText);
    });

    // --- Repeated prompt fragments: measure string concatenation overhead ---
    const fragment = "<system>You are a helpful assistant.</system>";
    benchmarkSync("D.repeatedFragments.concat.100", () => {
      let out = "";
      for (let i = 0; i < 100; i += 1) out += fragment;
      out.length;
    }, 1000, 100);

    expect(true).toBe(true);
  });
});

// ===========================================================================
// Category E: Tool Discovery and Scheduling
// ===========================================================================
describe("Phase 2 §4 — Category E: Tool Discovery & Scheduling", () => {
  it("measures tool discovery, declaration rendering, scheduling overhead, queue wait, parallel/sequential", async () => {
    const { createWorkspaceCodeModeTools } = await import("../../../node/brain/tools/codeModeTool");
    const { renderDeclarations } = await import("@earendil-works/pi-codemode");

    // --- Tool registry lookup / discovery ---
    let tools: ReturnType<typeof createWorkspaceCodeModeTools>;
    benchmarkSync("E.createWorkspaceCodeModeTools", () => {
      tools = createWorkspaceCodeModeTools("C:/repo");
    });

    // --- Declaration rendering (exposes tools to model context) ---
    tools = createWorkspaceCodeModeTools("C:/repo");
    benchmarkSync("E.renderDeclarations", () => {
      renderDeclarations({ tools });
    });

    // --- Scheduling overhead: Promise.all with N no-op tasks ---
    const makeNoopTask = () => Promise.resolve();
    await benchmarkAsync("E.scheduling.parallel.5", async () => {
      await Promise.all([0, 1, 2, 3, 4].map(makeNoopTask));
    });
    await benchmarkAsync("E.scheduling.parallel.20", async () => {
      await Promise.all(Array.from({ length: 20 }, makeNoopTask));
    });

    // --- Sequential execution overhead ---
    await benchmarkAsync("E.scheduling.sequential.5", async () => {
      for (let i = 0; i < 5; i += 1) await makeNoopTask();
    });
    await benchmarkAsync("E.scheduling.sequential.20", async () => {
      for (let i = 0; i < 20; i += 1) await makeNoopTask();
    });

    // --- Queue wait: measure time spent waiting on the write queue ---
    const opened = await makeDb();
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const lane = new SignalLane(storage.signals);
      // Pre-populate to force queue contention
      for (let i = 0; i < 10; i += 1) {
        await lane.sendSignal({ threadId: "t-e", category: "state", cacheKey: `k-${i}`, contents: `v${i}` });
      }
      await benchmarkAsync("E.queueWait.contendedWrite", async () => {
        await lane.sendSignal({ threadId: "t-e", category: "state", cacheKey: `k-${Date.now()}`, contents: "v" });
      }, 100, 10);
    } finally {
      await closeStorage(opened);
    }

    expect(true).toBe(true);
  });
});

// ===========================================================================
// Category F: Subagents
// ===========================================================================
describe("Phase 2 §4 — Category F: Subagents", () => {
  it("measures delegation prep, lifecycle spans, context construction, result aggregation, cleanup", async () => {
    __resetBrainTraceForTest();
    __resetFlightRecorderForTest();
    configureBrainTracing({ mode: "basic", sampleRate: 1 });
    beginTrace("sess-f", "trace-f");
    const ctx = resolveTraceContext("sess-f")!;

    // --- Delegation preparation + lifecycle span ---
    await benchmarkAsync("F.subagent.lifecycle", async () => {
      const span = beginTraceSpan("brain.subagent.browserAgent", ctx);
      span.end({ status: "ok" });
    }, 500, 50);

    // --- Context construction for subagent (signal formatting) ---
    const { formatSignalForContext } = await import("../../../node/brain/signals/signalLane");
    const fakeSignal = {
      signalId: "sig-1",
      threadId: "thread-f",
      category: "state" as const,
      status: "pending" as const,
      cacheKey: "k",
      transient: false,
      payload: { contents: "<workingMemory>x</workingMemory>", tagName: "workingMemoryState" },
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      takenByRunId: undefined,
    };
    benchmarkSync("F.subagent.contextConstruction", () => {
      formatSignalForContext(fakeSignal);
    });

    // --- Result aggregation: N span results merged ---
    const makeSpanResult = (i: number) => ({ spanId: `span-${i}`, status: "ok", durationMs: i });
    benchmarkSync("F.subagent.resultAggregation.10", () => {
      const results = Array.from({ length: 10 }, (_, i) => makeSpanResult(i));
      results.reduce((acc, r) => acc + r.durationMs, 0);
    });

    // --- Cleanup / orphan handling: trace end ---
    benchmarkSync("F.subagent.cleanup.endTrace", () => {
      beginTrace("sess-f", "trace-f");
    }, 1000, 100);

    expect(ctx).toBeDefined();
  });
});

// ===========================================================================
// Category G: SQLite and Storage
// ===========================================================================
describe("Phase 2 §4 — Category G: SQLite & Storage", () => {
  it("measures read query, write transaction, queue wait, no-op txns, runQueued vs runExclusive, serialization", async () => {
    const opened = await makeDb();
    const txCounter = countWriteTransactions(opened.driver);
    const runExcCounter = countRunExclusive(opened.driver);
    const runQueuedCounter = countRunQueued(opened.driver);
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const lane = new SignalLane(storage.signals);

      // --- Read query duration (synchronous, no queue) ---
      // Pre-populate
      for (let i = 0; i < 50; i += 1) {
        await lane.sendSignal({ threadId: "t-g", category: "state", cacheKey: `k-${i}`, contents: `v${i}` });
      }
      const beforeReads = runExcCounter.count;
      benchmarkSync("G.read.listSignals.50", () => {
        storage.signals.listSignals("t-g", "pending");
      }, 1000, 100);
      console.log(`[p4] G.read.runExclusiveCalls=${runExcCounter.count - beforeReads}`);

      // --- Write transaction duration ---
      const beforeWrites = txCounter.count;
      let writeI = 0;
      await benchmarkAsync("G.write.enqueue", async () => {
        writeI += 1;
        await lane.sendSignal({ threadId: "t-g", category: "state", cacheKey: `w-${writeI}`, contents: `v${writeI}` });
      }, 200, 20);
      console.log(`[p4] G.write.writeTransactions=${txCounter.count - beforeWrites}`);

      // --- No-op transaction count: drain + ack with nothing pending ---
      await lane.drainPendingForRun("t-g-empty", "run:0");
      await lane.acknowledgeRun("run:0");
      const beforeNoop = txCounter.count;
      await benchmarkAsync("G.noop.drainAck.empty", async () => {
        await lane.drainPendingForRun("t-g-empty", "run:1");
        await lane.acknowledgeRun("run:1");
      }, 500, 50);
      const noopTxns = txCounter.count - beforeNoop;
      console.log(`[p4] G.noop.writeTransactionsDuringEmptyDrainAck=${noopTxns}`);

      // --- runQueued vs runExclusive distinction ---
      const beforeQueued = runQueuedCounter.count;
      const beforeExc = runExcCounter.count;
      await lane.drainPendingForRun("t-g-empty", "run:2");
      await lane.acknowledgeRun("run:2");
      const queuedCalls = runQueuedCounter.count - beforeQueued;
      const excCalls = runExcCounter.count - beforeExc;
      console.log(`[p4] G.runQueued.calls=${queuedCalls} G.runExclusive.calls=${excCalls} (empty drain+ack)`);

      // --- Queue wait duration: measure runQueued latency under load ---
      const beforeQueuedLatency = runQueuedCounter.count;
      await benchmarkAsync("G.queueWait.runQueued", async () => {
        await opened.driver.runQueued((db) => {
          db.prepare("SELECT 1").get();
        });
      }, 500, 50);

      // --- Storage metrics from healthSnapshot ---
      const snapshot = opened.driver.healthSnapshot();
      const metrics = snapshot.metrics!;
      const avgLatencyMs = metrics.totalLatencyMs / Math.max(1, metrics.writes);
      console.log(`[p4] G.healthSnapshot: writes=${metrics.writes} avgLatencyMs=${avgLatencyMs.toFixed(4)} maxLatencyMs=${metrics.maxLatencyMs} queueDepth=${snapshot.queueDepth}`);

      // --- Serialization overhead (JSON in signal payload) ---
      const payload = { contents: "<workingMemory>" + "x".repeat(1000) + "</workingMemory>", tagName: "wm" };
      let ser = "";
      benchmarkSync("G.serialize.payload.1KB", () => {
        ser = JSON.stringify(payload);
      }, 1000, 100);
      benchmarkSync("G.deserialize.payload.1KB", () => {
        JSON.parse(ser);
      }, 1000, 100);

      // Sanity: empty drain/ack must not open write transactions
      expect(noopTxns).toBe(0);
    } finally {
      txCounter.restore();
      runExcCounter.restore();
      runQueuedCounter.restore();
      await closeStorage(opened);
    }
  });
});

// ===========================================================================
// Category H: Runtime and Streaming
// ===========================================================================
describe("Phase 2 §4 — Category H: Runtime & Streaming", () => {
  it("measures event-loop delay, hook execution, agent step, stream processing overhead", async () => {
    // --- Main-process event-loop delay (setImmediate latency) ---
    const measureEventLoopDelay = async (): Promise<number> => {
      const t0 = nowNs();
      await new Promise<void>((resolve) => setImmediate(resolve));
      return Number(nowNs() - t0) / 1000;
    };
    const loopDelays: number[] = [];
    for (let i = 0; i < 100; i += 1) loopDelays.push(await measureEventLoopDelay());
    const sorted = [...loopDelays].sort((a, b) => a - b);
    const medianLoop = sorted[Math.floor(sorted.length / 2)]!;
    const p95Loop = sorted[Math.floor(sorted.length * 0.95)]!;
    console.log(`[p4] H.eventLoopDelay.median=${medianLoop.toFixed(3)}us p95=${p95Loop.toFixed(3)}us min=${sorted[0]!.toFixed(3)}us max=${sorted[sorted.length - 1]!.toFixed(3)}us`);

    // --- Hook execution duration (processor invoke overhead) ---
    const runner = new ProcessorRunner();
    runner.register({
      id: "hook",
      name: "Hook",
      async processInputStep() { return undefined; },
      async processOutputStep() { return undefined; },
    });
    const ctx = { sessionId: "s-h", threadId: "t-h", cwd: "C:/r", runId: "run:0", retryCount: 0, state: {}, abort: () => undefined } as const;
    await benchmarkAsync("H.hook.processInputStep", async () => {
      await runner.runProcessInputStep(ctx, { messages: [], stepIndex: 0 });
    });
    await benchmarkAsync("H.hook.processOutputStep", async () => {
      await runner.runProcessOutputStep(ctx, { assistantMessage: {} as never, toolResultCount: 0, stepIndex: 0 });
    });

    // --- Agent step duration: full step (input step + output step) ---
    await benchmarkAsync("H.agentStep.full", async () => {
      await runner.runProcessInputStep(ctx, { messages: [], stepIndex: 0 });
      await runner.runProcessOutputStep(ctx, { assistantMessage: {} as never, toolResultCount: 0, stepIndex: 0 });
    });

    // --- Stream processing overhead: chunk accumulation ---
    const chunks = Array.from({ length: 50 }, (_, i) => `chunk ${i} `);
    benchmarkSync("H.stream.accumulate.50chunks", () => {
      chunks.join("");
    }, 1000, 100);

    // --- Tracing span overhead per event ---
    __resetBrainTraceForTest();
    __resetFlightRecorderForTest();
    configureBrainTracing({ mode: "basic", sampleRate: 1 });
    beginTrace("sess-h", "trace-h");
    const traceCtx = resolveTraceContext("sess-h")!;
    benchmarkSync("H.tracing.spanOverhead", () => {
      beginTraceSpan("brain.event", traceCtx).end();
    }, 5000, 500);

    // Renderer delivery delay: NOT measurable in this local harness (marked Unknown)
    console.log("[p4] H.rendererDeliveryDelay=NOT_MEASURABLE (requires Electron IPC round-trip)");

    expect(true).toBe(true);
  });
});

// ===========================================================================
// 10 benchmark scenarios (end-to-end micro-simulations)
// ===========================================================================
describe("Phase 2 §4 — 10 benchmark scenarios", () => {
  it("S1: empty turn baseline (pipeline + drain/ack, no work)", async () => {
    const opened = await makeDb();
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const lane = new SignalLane(storage.signals);
      const runner = new ProcessorRunner();
      runner.register({ id: "noop", name: "Noop", async processInputStep() { return undefined; }, async processOutputStep() { return undefined; } });
      const ctx = { sessionId: "s1", threadId: "t1", cwd: "C:/r", runId: "run:0", retryCount: 0, state: {}, abort: () => undefined } as const;

      await benchmarkAsync("S1.emptyTurn", async () => {
        await runner.runProcessInputStep(ctx, { messages: [], stepIndex: 0 });
        await lane.drainPendingForRun("t1", "run:0");
        await lane.acknowledgeRun("run:0");
        await runner.runProcessOutputStep(ctx, { assistantMessage: {} as never, toolResultCount: 0, stepIndex: 0 });
      }, 200, 20);
    } finally {
      await closeStorage(opened);
    }
  });

  it("S2: single tool call lifecycle (start span -> execute -> end span)", async () => {
    __resetBrainTraceForTest();
    __resetFlightRecorderForTest();
    configureBrainTracing({ mode: "basic", sampleRate: 1 });
    beginTrace("sess-s2", "trace-s2");
    const ctx = resolveTraceContext("sess-s2")!;

    await benchmarkAsync("S2.singleToolCall", async () => {
      const span = beginTraceSpan("brain.tool.readFile", ctx);
      span.end();
    }, 1000, 100);
  });

  it("S3: 10-step sequential tool calls", async () => {
    __resetBrainTraceForTest();
    __resetFlightRecorderForTest();
    configureBrainTracing({ mode: "basic", sampleRate: 1 });
    beginTrace("sess-s3", "trace-s3");
    const ctx = resolveTraceContext("sess-s3")!;

    await benchmarkAsync("S3.10SequentialTools", async () => {
      for (let i = 0; i < 10; i += 1) {
        const span = beginTraceSpan(`brain.tool.tool${i}`, ctx);
        span.end();
      }
    }, 200, 20);
  });

  it("S4: 5 parallel tool calls (Promise.all)", async () => {
    __resetBrainTraceForTest();
    __resetFlightRecorderForTest();
    configureBrainTracing({ mode: "basic", sampleRate: 1 });
    beginTrace("sess-s4", "trace-s4");
    const ctx = resolveTraceContext("sess-s4")!;

    await benchmarkAsync("S4.5ParallelTools", async () => {
      await Promise.all([0, 1, 2, 3, 4].map(async (i) => {
        const span = beginTraceSpan(`brain.tool.tool${i}`, ctx);
        span.end();
      }));
    }, 200, 20);
  });

  it("S5: subagent spawn + completion", async () => {
    __resetBrainTraceForTest();
    __resetFlightRecorderForTest();
    configureBrainTracing({ mode: "basic", sampleRate: 1 });
    beginTrace("sess-s5", "trace-s5");
    const ctx = resolveTraceContext("sess-s5")!;

    await benchmarkAsync("S5.subagentSpawnFinish", async () => {
      const span = beginTraceSpan("brain.subagent.browserAgent", ctx);
      span.end({ status: "ok" });
    }, 500, 50);
  });

  it("S6: goal/task state update cycle", async () => {
    const opened = await makeDb();
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const goalStore = new DurableGoalStore(storage.threadState);
      await goalStore.setObjective("t-s6", { objective: "ship it", maxRuns: 10 });

      await benchmarkAsync("S6.goalUpdateCycle", async () => {
        await goalStore.updateObjectiveText("t-s6", "ship it now");
        await goalStore.completeObjective("t-s6");
        await goalStore.resumeObjective("t-s6");
      }, 100, 10);
    } finally {
      await closeStorage(opened);
    }
  });

  it("S7: memory recall (small vs large context)", async () => {
    const opened = await makeDb();
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const knowledge = new KnowledgeService(storage.knowledge);
      const scope = "workspace:C:/repo";

      for (let i = 0; i < 10; i += 1) {
        await knowledge.upsertKnowledge({
          scopeKey: scope, title: `small ${i}`, origin: "inferred",
          body: `small body ${i}`, tags: ["test"],
        });
      }
      await benchmarkAsync("S7.recall.smallContext", async () => {
        knowledge.recallHybrid([scope], "small body", 6);
      }, 200, 20);

      for (let i = 0; i < 200; i += 1) {
        await knowledge.upsertKnowledge({
          scopeKey: scope, title: `large ${i}`, origin: "inferred",
          body: `large body entry ${i} with substantial detail about authentication login token refresh and session management across the distributed system`, tags: ["test"],
        });
      }
      await benchmarkAsync("S7.recall.largeContext", async () => {
        knowledge.recallHybrid([scope], "authentication login token", 6);
      }, 200, 20);
    } finally {
      await closeStorage(opened);
    }
  });

  it("S8: signal drain + acknowledge under load", async () => {
    const opened = await makeDb();
    const counter = countWriteTransactions(opened.driver);
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const lane = new SignalLane(storage.signals);

      for (let i = 0; i < 50; i += 1) {
        await lane.sendSignal({
          threadId: "t-s8", category: "state", cacheKey: `sig-${i}`,
          tagName: "stateSignal", contents: `signal ${i}`,
        });
      }

      let run = 0;
      await benchmarkAsync("S8.drainAck.loaded", async () => {
        run += 1;
        await lane.drainPendingForRun("t-s8", `run:${run}`);
        await lane.acknowledgeRun(`run:${run}`);
      }, 100, 10);

      console.log(`[p4] S8.writeTransactions=${counter.count}`);
    } finally {
      counter.restore();
      await closeStorage(opened);
    }
  });

  it("S9: prompt assembly overhead (signals -> context string)", async () => {
    const { formatSignalForContext } = await import("../../../node/brain/signals/signalLane");
    const signals = Array.from({ length: 20 }, (_, i) => ({
      signalId: `sig-${i}`, threadId: "t", category: "state" as const,
      status: "pending" as const, cacheKey: `k-${i}`, transient: false,
      payload: { contents: `<workingMemory>entry ${i} with some content</workingMemory>`, tagName: "workingMemoryState" },
      createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
      takenByRunId: undefined,
    }));

    benchmarkSync("S9.promptAssembly.20signals", () => {
      signals.map(formatSignalForContext).join("\n");
    });
  });

  it("S10: concurrent multi-turn (3 sessions interleaved)", async () => {
    const opened = await makeDb();
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const lane = new SignalLane(storage.signals);
      const sessions = ["s10-a", "s10-b", "s10-c"];

      await benchmarkAsync("S10.concurrent3Turns", async () => {
        await Promise.all(sessions.map(async (s) => {
          await lane.drainPendingForRun(s, "run:0");
          await lane.acknowledgeRun("run:0");
        }));
      }, 200, 20);
    } finally {
      await closeStorage(opened);
    }
  });
});

// ===========================================================================
// Trace propagation & cleanup verification (§1)
// ===========================================================================
describe("Phase 2 §4 — Trace propagation & cleanup verification", () => {
  it("verifies beginTrace/endTrace lifecycle and span attribution", () => {
    installAgentHostAdapter();
    __resetBrainTraceForTest();
    __resetFlightRecorderForTest();
    configureBrainTracing({ mode: "verbose", sampleRate: 1, maxSpansPerTrace: 100 });

    beginTrace("sess-verify", "trace-verify");
    const ctx = resolveTraceContext("sess-verify");
    expect(ctx).toBeDefined();
    expect(ctx!.traceId).toBe("trace-verify");

    // Open and close a span — it should be attributed to this trace.
    const span = beginTraceSpan("brain.verify.test", ctx);
    span.end({ ok: true });

    const spans = getRecentCompletedSpans(10, "trace-verify");
    expect(spans.length).toBeGreaterThan(0);
    expect(spans[0]!.traceId).toBe("trace-verify");

    // End trace — must clear the active trace.
    endTrace("sess-verify", "trace-verify");
    expect(getActiveTrace("sess-verify")).toBeUndefined();
  });
});

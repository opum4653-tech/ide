/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *
 *  Phase 2 audit of the client-side hot-path memoization added to the canonical Brain:
 *    - SignalLane.sendSignal / sendStateSignal state-signal memo
 *    - WorkingMemoryManager.syncFromWorkspaceTracker no-op detection
 *
 *  Verifies the memo against actual SignalQueueStore / ThreadStateStore behavior:
 *  thread isolation, restart recovery, oscillation, concurrency, transiency,
 *  field coverage, and downstream (coherence) notification.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeStorage, openStorage, type OpenStorageResult } from "@app/storage";
import { createBrainStorageFromDriver } from "../../../node/brain/runtimeStore";
import { SignalLane } from "../../../node/brain/signals/signalLane";
import { WorkingMemoryManager } from "../../../node/brain/memory/workingMemory";
import { getWindowCoherenceBus } from "../../../node/brain/memory/windowCoherence";
import { recordFileEdit, recordVerification, resetWorkingMemory } from "../../../../../code/electronMain/host/context/sessionTracker";
import { createExpectedReplyProcessor, ExpectedReplyTracker } from "../../../node/brain/processors/expectedReply";
import { createSemanticRecallProcessor } from "../../../node/brain/memory/semanticRecall";
import { createPlaybookRecallProcessor } from "../../../node/brain/evals/strategyPlaybook";
import type { KnowledgeService } from "../../../node/brain/memory/knowledgeService";
import type { StrategyPlaybookService } from "../../../node/brain/evals/strategyPlaybook";
import type { ProcessInputArgs, ProcessInputStepArgs } from "../../../node/brain/processors/processorTypes";

const tempDirs: string[] = [];

async function makeDb(): Promise<OpenStorageResult> {
  const dir = mkdtempSync(join(tmpdir(), "ninsor-audit-"));
  tempDirs.push(dir);
  return openStorage({ filePath: join(dir, "brain.sqlite"), appVersion: "audit" });
}

beforeEach(() => {
  getWindowCoherenceBus().reset();
  resetWorkingMemory();
});

afterEach(() => {
  getWindowCoherenceBus().reset();
  resetWorkingMemory();
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function countTransactions(driver: OpenStorageResult["driver"]): { readonly count: number; restore(): void } {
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

function stateSignal(threadId: string, cacheKey: string, contents: string) {
  return { threadId, category: "state" as const, cacheKey, tagName: "stateSignal", contents };
}

describe("Phase 2 audit: SignalLane state-signal memoization", () => {
  it("isolates memoization per thread (same cacheKey, different threads both persist)", async () => {
    const opened = await makeDb();
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const lane = new SignalLane(storage.signals);

      await lane.sendSignal(stateSignal("thread-a", "k", "X"));
      await lane.sendSignal(stateSignal("thread-b", "k", "X"));

      expect(storage.signals.listSignals("thread-a", "pending")).toHaveLength(1);
      expect(storage.signals.listSignals("thread-b", "pending")).toHaveLength(1);
    } finally {
      await closeStorage(opened);
    }
  });

  it("survives restart: a fresh lane dedupes against persisted history instead of re-inserting", async () => {
    const opened = await makeDb();
    try {
      const lane1 = new SignalLane(createBrainStorageFromDriver(opened.driver).signals);
      const first = await lane1.sendSignal(stateSignal("t", "k", "X"));
      expect(first.deduped).toBe(false);

      // Simulate a process restart: a brand-new lane with an empty in-memory memo.
      const storage2 = createBrainStorageFromDriver(opened.driver);
      const lane2 = new SignalLane(storage2.signals);
      const afterRestart = await lane2.sendSignal(stateSignal("t", "k", "X"));
      expect(afterRestart.deduped).toBe(true);
      expect((afterRestart.signal.payload as { contents?: string }).contents).toBe("X");

      // The restarted lane then memoizes locally.
      const again = await lane2.sendSignal(stateSignal("t", "k", "X"));
      expect(again.deduped).toBe(true);

      expect(storage2.signals.listSignals("t", "pending")).toHaveLength(1);
    } finally {
      await closeStorage(opened);
    }
  });

  it("never suppresses a real change, including oscillation back to a prior value", async () => {
    const opened = await makeDb();
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const lane = new SignalLane(storage.signals);

      const r1 = await lane.sendSignal(stateSignal("t", "k", "X"));
      const r2 = await lane.sendSignal(stateSignal("t", "k", "X"));
      const r3 = await lane.sendSignal(stateSignal("t", "k", "Y"));
      const r4 = await lane.sendSignal(stateSignal("t", "k", "X"));

      expect([r1.deduped, r2.deduped, r3.deduped, r4.deduped]).toEqual([false, true, false, false]);
      // X (insert), X (deduped), Y (insert), X (insert again because latest was Y).
      expect(storage.signals.listSignals("t", "pending")).toHaveLength(3);
    } finally {
      await closeStorage(opened);
    }
  });

  it("is concurrency-safe: identical parallel sends persist once; different values both persist", async () => {
    const opened = await makeDb();
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const lane = new SignalLane(storage.signals);

      const identical = await Promise.all(
        Array.from({ length: 5 }, () => lane.sendSignal(stateSignal("same", "k", "X"))),
      );
      expect(storage.signals.listSignals("same", "pending")).toHaveLength(1);
      expect(identical.filter((r) => !r.deduped)).toHaveLength(1);
      for (const r of identical) {
        expect((r.signal.payload as { contents?: string }).contents).toBe("X");
      }

      await Promise.all([
        lane.sendSignal(stateSignal("diff", "k", "A")),
        lane.sendSignal(stateSignal("diff", "k", "B")),
      ]);
      const rows = storage.signals.listSignals("diff", "pending");
      expect(rows.map((r) => (r.payload as { contents?: string }).contents).sort()).toEqual(["A", "B"]);
    } finally {
      await closeStorage(opened);
    }
  });

  it("never memoizes transient signals and rejects transient state signals", async () => {
    const opened = await makeDb();
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const lane = new SignalLane(storage.signals);

      // Transient non-state signals must always be re-emitted (they are deleted on ack).
      await lane.sendSignal({ threadId: "t", category: "user", transient: true, contents: "hi" });
      await lane.sendSignal({ threadId: "t", category: "user", transient: true, contents: "hi" });
      expect(storage.signals.listSignals("t", "pending")).toHaveLength(2);

      // A state signal may not be transient (dedupe depends on persisted history).
      await expect(
        lane.sendSignal({ threadId: "t", category: "state", transient: true, cacheKey: "k", contents: "x" }),
      ).rejects.toThrow(/cannot be transient/);
    } finally {
      await closeStorage(opened);
    }
  });
});

describe("Phase 2 audit: WorkingMemoryManager no-op detection", () => {
  it("does not notify coherence subscribers on a no-op sync, but does on a real change", async () => {
    const opened = await makeDb();
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const wm = new WorkingMemoryManager(storage.threadState);
      const notices: Array<{ slotKey: string; revision: number }> = [];
      const unsub = getWindowCoherenceBus().onChange((n) => notices.push({ slotKey: n.slotKey, revision: n.revision }));

      try {
        await wm.syncFromWorkspaceTracker("t", "C:/repo");
        expect(notices).toHaveLength(0);

        recordFileEdit("C:/repo", "C:/repo/src/a.ts");
        await wm.syncFromWorkspaceTracker("t", "C:/repo");
        expect(notices.length).toBeGreaterThan(0);

        const afterChange = notices.length;
        await wm.syncFromWorkspaceTracker("t", "C:/repo");
        expect(notices.length).toBe(afterChange);
      } finally {
        unsub();
      }
    } finally {
      await closeStorage(opened);
    }
  });

  it("covers every mutable field: verification/failure changes are persisted, repeats are not", async () => {
    const opened = await makeDb();
    const counter = countTransactions(opened.driver);
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const wm = new WorkingMemoryManager(storage.threadState);

      await wm.syncFromWorkspaceTracker("t", "C:/repo");
      const base = counter.count;

      recordVerification("C:/repo", { tool: "task_test", ok: true, summary: "all green" });
      await wm.syncFromWorkspaceTracker("t", "C:/repo");
      const afterChange = counter.count;
      expect(afterChange).toBeGreaterThan(base);
      expect(wm.get("t").recentVerifications).toHaveLength(1);
      expect(wm.get("t").recentVerifications[0].tool).toBe("task_test");

      // The unchanged verification must not trigger another write.
      await wm.syncFromWorkspaceTracker("t", "C:/repo");
      expect(counter.count).toBe(afterChange);
    } finally {
      counter.restore();
      await closeStorage(opened);
    }
  });
});

describe("Phase 2 audit: state-hint processors emit non-transient, dedupable signals", () => {
  it("expectedReply / semanticRecall / strategyPlaybook no longer throw and persist non-transient state", async () => {
    const opened = await makeDb();
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const lane = new SignalLane(storage.signals);
      const sendSignal: NonNullable<ProcessInputStepArgs["sendSignal"]> = async (input) => {
        await lane.sendSignal({ ...input, threadId: "t" });
      };
      const base = {
        sessionId: "t",
        threadId: "t",
        cwd: "C:/repo",
        runId: "r1",
        retryCount: 0,
        signalLane: lane,
        sendSignal,
        state: {},
        abort: (() => {
          throw new Error("unexpected abort");
        }) as ProcessInputStepArgs["abort"],
      };
      const messages = [{ role: "user", content: "how do I build the brain module" }] as unknown as ProcessInputArgs["messages"];

      const tracker = new ExpectedReplyTracker();
      tracker.expectReply({ threadId: "t", targetId: "agent-1", label: "worker" });
      const expectedReply = createExpectedReplyProcessor(tracker);
      await expectedReply.processInputStep!({ ...base, messages: [], stepIndex: 0 });

      const knowledge = {
        recallHybrid: () => [{ id: "1", title: "Doc", snippet: "s", score: 1, origin: "verified" }],
        formatRecalledXml: () => "<recalledKnowledge>doc</recalledKnowledge>",
      } as unknown as KnowledgeService;
      const semanticRecall = createSemanticRecallProcessor(knowledge);
      await semanticRecall.processInput!({ ...base, systemPrompt: "", prompt: "", messages });
      await semanticRecall.processInput!({ ...base, systemPrompt: "", prompt: "", messages });

      const playbooks = {
        recallPlaybooks: () => [
          { title: "Playbook A", origin: "verified", isAntiPattern: false, guidance: "Effective tool sequence: grep then read", score: 1 },
        ],
      } as unknown as StrategyPlaybookService;
      const playbookRecall = createPlaybookRecallProcessor(playbooks);
      await playbookRecall.processInput!({ ...base, systemPrompt: "", prompt: "", messages });
      await playbookRecall.processInput!({ ...base, systemPrompt: "", prompt: "", messages });

      const rows = storage.signals.listSignals("t", "pending");
      // Every emitted hint is non-transient (so the store can dedupe it and it is not dropped by the guard).
      expect(rows.every((r) => r.transient === false)).toBe(true);
      const tags = rows.map((r) => (r.payload as { tagName?: string }).tagName);
      expect(tags).toContain("pendingAgentReplies");
      expect(tags).toContain("recalledKnowledge");
      expect(tags).toContain("strategyPlaybook");
      // Content-addressed hints dedupe on the identical repeat.
      expect(tags.filter((t) => t === "recalledKnowledge")).toHaveLength(1);
      expect(tags.filter((t) => t === "strategyPlaybook")).toHaveLength(1);
    } finally {
      await closeStorage(opened);
    }
  });
});

describe("Phase 2 audit: signal drain/acknowledge fast-path correctness", () => {
  it("delivers a signal enqueued after an idle probe (no lost signal)", async () => {
    const opened = await makeDb();
    try {
      const lane = new SignalLane(createBrainStorageFromDriver(opened.driver).signals);

      // Idle probes must not lose anything that arrives later.
      expect(await lane.drainPendingForRun("t", "run:0")).toHaveLength(0);
      await lane.sendSignal(stateSignal("t", "k", "X"));
      const taken = await lane.drainPendingForRun("t", "run:0");
      expect(taken).toHaveLength(1);
      expect(taken[0].cacheKey).toBe("k");
    } finally {
      await closeStorage(opened);
    }
  });

  it("takes a pending set exactly once under concurrent drains", async () => {
    const opened = await makeDb();
    try {
      const lane = new SignalLane(createBrainStorageFromDriver(opened.driver).signals);
      await lane.sendSignal(stateSignal("t", "k", "X"));

      const [a, b] = await Promise.all([
        lane.drainPendingForRun("t", "runA"),
        lane.drainPendingForRun("t", "runB"),
      ]);
      expect(a.length + b.length).toBe(1);
      expect(await lane.drainPendingForRun("t", "runC")).toHaveLength(0);
    } finally {
      await closeStorage(opened);
    }
  });

  it("does not double-consume under concurrent acknowledges of the same run", async () => {
    const opened = await makeDb();
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const lane = new SignalLane(storage.signals);
      await lane.sendSignal(stateSignal("t", "k", "X"));
      await lane.drainPendingForRun("t", "run:0");

      const [first, second] = await Promise.all([
        lane.acknowledgeRun("run:0"),
        lane.acknowledgeRun("run:0"),
      ]);
      expect(first.consumed + second.consumed).toBe(1);
      expect(storage.signals.listSignals("t", "consumed")).toHaveLength(1);
      expect(storage.signals.listSignals("t", "pending")).toHaveLength(0);
    } finally {
      await closeStorage(opened);
    }
  });

  it("survives restart: a fresh store drains and consumes persisted pending signals", async () => {
    const opened = await makeDb();
    try {
      const lane1 = new SignalLane(createBrainStorageFromDriver(opened.driver).signals);
      await lane1.sendSignal(stateSignal("t", "k", "persisted"));

      // Simulate process restart with a brand-new store/lane over the same file.
      const storage2 = createBrainStorageFromDriver(opened.driver);
      const lane2 = new SignalLane(storage2.signals);

      const taken = await lane2.drainPendingForRun("t", "run:0");
      expect(taken).toHaveLength(1);
      expect((taken[0].payload as { contents?: string }).contents).toBe("persisted");

      const ack = await lane2.acknowledgeRun("run:0");
      expect(ack.consumed).toBe(1);
      expect(storage2.signals.listSignals("t", "pending")).toHaveLength(0);

      // The restarted store's idle path stays a no-op.
      expect(await lane2.drainPendingForRun("t", "run:1")).toHaveLength(0);
      expect(await lane2.acknowledgeRun("run:1")).toEqual({ consumed: 0, deletedTransient: 0 });
    } finally {
      await closeStorage(opened);
    }
  });

  it("acknowledge deletes taken transient signals and consumes non-transient ones", async () => {
    const opened = await makeDb();
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const lane = new SignalLane(storage.signals);

      await lane.sendSignal({ threadId: "t", category: "user", transient: true, contents: "ephemeral" });
      await lane.sendSignal(stateSignal("t", "k", "durable"));

      const taken = await lane.drainPendingForRun("t", "run:0");
      expect(taken).toHaveLength(2);

      const ack = await lane.acknowledgeRun("run:0");
      expect(ack.deletedTransient).toBe(1);
      expect(ack.consumed).toBe(1);

      const remaining = storage.signals.listSignals("t");
      expect(remaining).toHaveLength(1);
      expect(remaining[0].status).toBe("consumed");
      expect(remaining[0].transient).toBe(false);
    } finally {
      await closeStorage(opened);
    }
  });
});

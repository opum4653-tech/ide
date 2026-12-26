/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeStorage, openStorage, type OpenStorageResult } from "@app/storage";
import { afterEach, describe, expect, it, vi } from "vitest";
import { recordToolFailure, recordVerification, resetWorkingMemory } from "../../../../../../code/electronMain/host/context/sessionTracker";
import { createWorkspaceVerificationScorer, TaskCompletionEvaluator } from "../../../../node/brain/evals/taskCompletion";
import { createBrainStorageFromDriver } from "../../../../node/brain/runtimeStore";
import { SignalLane } from "../../../../node/brain/signals/signalLane";
import { GoalActivityTracker } from "../../../../node/brain/goal/goalActivity";
import { createGoalStateProcessor, GoalJudgeRunner, stableObjectiveCacheKey } from "../../../../node/brain/goal/goalJudge";
import { DurableGoalStore, formatGoalBudgetPausedReason } from "../../../../node/brain/goal/goalStore";

const tempDirs: string[] = [];

async function makeTempStorage(): Promise<OpenStorageResult> {
  const dir = mkdtempSync(join(tmpdir(), "app-brain-p4-"));
  tempDirs.push(dir);
  return openStorage({ filePath: join(dir, "brain.sqlite"), appVersion: "test" });
}

afterEach(() => {
  resetWorkingMemory("C:/repo");
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Phase 4 Goal Judge, Activity Tracker & Task Completion Scorers", () => {
  it("keeps state signal cache key stable across runsUsed changes and evaluates continue -> waiting -> done", async () => {
    const opened = await makeTempStorage();
    try {
      const bundle = createBrainStorageFromDriver(opened.driver);
      const goalStore = new DurableGoalStore(bundle.threadState);
      const signalLane = new SignalLane(bundle.signals);

      const created = await goalStore.setObjective("t1", {
        objective: "Ship type-safe workflow engine",
        maxRuns: 4,
      });
      const key1 = stableObjectiveCacheKey(created.value);
      const key2 = stableObjectiveCacheKey({ ...created.value, runsUsed: 3 } as typeof created.value);
      expect(key1).toBe(key2);

      const stateProc = createGoalStateProcessor(goalStore);
      await stateProc.processInputStep!({
        sessionId: "s1",
        threadId: "t1",
        cwd: "C:/repo",
        runId: "r1",
        retryCount: 0,
        signalLane,
        abort: (() => {
          throw new Error("abort");
        }) as never,
        state: {},
        messages: [],
        stepIndex: 0,
      });
      expect(bundle.signals.listSignals("t1", "pending")).toHaveLength(1);

      const decisions = [
        '{"decision":"continue","reason":"Write unit tests for resume"}',
        '{"decision":"waiting","reason":"Waiting for user approval on migration"}',
        '{"decision":"done","reason":"All workflow tests passing"}',
      ];
      const judge = new GoalJudgeRunner(
        goalStore,
        vi.fn(async () => decisions.shift()!),
        bundle.ops,
      );

      const r1 = await judge.evaluateTurn({
        sessionId: "s1",
        threadId: "t1",
        cwd: "C:/repo",
        lastAssistantText: "Implemented workflowEngine.ts",
      });
      expect(r1.evaluated).toBe(true);
      if (r1.evaluated && r1.kind === "judged") {
        expect(r1.shouldContinue).toBe(true);
        expect(r1.feedbackPrompt).toContain("Write unit tests for resume");
        expect(r1.goal.runsUsed).toBe(1);
      }

      const r2 = await judge.evaluateTurn({
        sessionId: "s1",
        threadId: "t1",
        cwd: "C:/repo",
        lastAssistantText: "Ready for approval?",
      });
      expect(r2.evaluated).toBe(true);
      if (r2.evaluated && r2.kind === "judged") {
        expect(r2.decision).toBe("waiting");
        expect(r2.shouldContinue).toBe(false);
        expect(r2.goal.status).toBe("active");
      }

      const r3 = await judge.evaluateTurn({
        sessionId: "s1",
        threadId: "t1",
        cwd: "C:/repo",
        lastAssistantText: "Approved and tests passed.",
      });
      expect(r3.evaluated).toBe(true);
      if (r3.evaluated && r3.kind === "judged") {
        expect(r3.decision).toBe("done");
        expect(r3.goal.status).toBe("done");
      }
      expect(bundle.ops.listScores({ scorerId: "goal-scorer" })).toHaveLength(3);
    } finally {
      await closeStorage(opened);
    }
  });

  it("enforces budget guard and discards superseded verdicts if paused mid-judge", async () => {
    const opened = await makeTempStorage();
    try {
      const bundle = createBrainStorageFromDriver(opened.driver);
      const goalStore = new DurableGoalStore(bundle.threadState);

      await goalStore.setObjective("t-race", { objective: "Refactor", maxRuns: 5 });
      const judgeRace = new GoalJudgeRunner(
        goalStore,
        async () => {
          await goalStore.pauseObjective("t-race", "User paused");
          return '{"decision":"continue","reason":"Keep going"}';
        },
        bundle.ops,
      );
      const res = await judgeRace.evaluateTurn({
        sessionId: "s2",
        threadId: "t-race",
        cwd: "C:/repo",
        lastAssistantText: "Working",
      });
      expect(res).toEqual({ evaluated: true, kind: "superseded", shouldContinue: false });
      expect(goalStore.getObjective("t-race")?.status).toBe("paused");

      // Budget guard when runsUsed >= maxRuns
      await goalStore.setObjective("t-budget", { objective: "Loop", maxRuns: 1 });
      const judgeBudget = new GoalJudgeRunner(
        goalStore,
        vi.fn(async () => '{"decision":"continue","reason":"Still working"}'),
      );
      const out = await judgeBudget.evaluateTurn({
        sessionId: "s3",
        threadId: "t-budget",
        cwd: "C:/repo",
        lastAssistantText: "Step 1",
      });
      expect(out.evaluated).toBe(true);
      if (out.evaluated && out.kind === "judged") {
        expect(out.shouldContinue).toBe(false);
        expect(out.goal.status).toBe("paused");
        expect(out.goal.pausedReason).toBe(formatGoalBudgetPausedReason(1));
      }
    } finally {
      await closeStorage(opened);
    }
  });

  it("tracks goal active duration and enforces workspace verification scorer gate", async () => {
    const opened = await makeTempStorage();
    try {
      const bundle = createBrainStorageFromDriver(opened.driver);
      const goalStore = new DurableGoalStore(bundle.threadState);
      let clock = 1000;
      const activity = new GoalActivityTracker(goalStore, () => clock);

      await goalStore.setObjective("t-act", { objective: "Track time" });
      activity.begin("t-act");
      clock = 3500;
      const total = await activity.stop("t-act");
      expect(total).toBe(2500);

      const evaluator = new TaskCompletionEvaluator(bundle.ops, [createWorkspaceVerificationScorer()]);
      recordToolFailure("C:/repo", "bash", "tsc failed");
      const failRes = await evaluator.evaluate({
        sessionId: "s1",
        threadId: "t-act",
        cwd: "C:/repo",
        lastAssistantText: "Fixed",
        messages: [],
      });
      expect(failRes.complete).toBe(false);
      expect(failRes.feedback).toContain("Unresolved failure in bash");

      recordVerification("C:/repo", { tool: "bash", ok: true, summary: "tsc passed" });
      const passRes = await evaluator.evaluate({
        sessionId: "s1",
        threadId: "t-act",
        cwd: "C:/repo",
        lastAssistantText: "All verified",
        messages: [],
      });
      expect(passRes.complete).toBe(true);
    } finally {
      await closeStorage(opened);
    }
  });
});

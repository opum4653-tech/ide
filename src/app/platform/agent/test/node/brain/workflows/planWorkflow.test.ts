/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { brainDir, closeStorage, openStorage, TaskCatalog, type OpenStorageResult } from "@app/storage";
import { TaskService } from "../../../../node/host/core/taskService";
import { afterEach, describe, expect, it, vi } from "vitest";
import { product } from "@app/product";
import { filterToolsForMode } from "../../../../node/tools/router/catalog";
import { BrainAgentController } from "../../../../node/brain/controller/agentController";
import { PlanApprovalBridge } from "../../../../node/brain/controller/planApproval";
import { DurableGoalStore } from "../../../../node/brain/goal/goalStore";
import { assessPromptClarityAndImpact, createClarifierAndImpactGateProcessor } from "../../../../node/brain/processors/clarifierGate";
import { createBrainStorageFromDriver } from "../../../../node/brain/runtimeStore";
import { SignalLane } from "../../../../node/brain/signals/signalLane";
import { PlanApprovalManager } from "../../../../node/brain/workflows/planWorkflow";

const tempDirs: string[] = [];
const originalAgentDir = process.env.APP_AGENT_DIR;

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function openTempBrainDb(dbFile: string): Promise<OpenStorageResult> {
  return openStorage({ filePath: dbFile, appVersion: "test" });
}

afterEach(() => {
  if (originalAgentDir === undefined) {
    delete process.env.APP_AGENT_DIR;
  } else {
    process.env.APP_AGENT_DIR = originalAgentDir;
  }
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("P2.3 PlanApprovalWorkflow (submitPlan) & Clarifier/Impact Gate", () => {
  it("suspends submitPlan durably, survives SQLite reopen/restart, and resumes approval into GoalStore", async () => {
    const dir = makeTempDir("app-plan-wf-");
    process.env.APP_AGENT_DIR = join(dir, "runtime");
    const dbFile = join(dir, "brain.sqlite");
    const repo = join(dir, "repo");
    mkdirSync(repo, { recursive: true });
    writeFileSync(join(repo, "featurePlan.md"), "# Auth Rollout\n\n- Step 1: Add JWT guard\n", "utf8");

    const opened1 = await openTempBrainDb(dbFile);
    let runId = "";
    try {
      const b1 = createBrainStorageFromDriver(opened1.driver);
      const lane1 = new SignalLane(b1.signals);
      const goals1 = new DurableGoalStore(b1.threadState);
      const mgr1 = new PlanApprovalManager(b1.workflows, b1.threadState, new PlanApprovalBridge(goals1, lane1), lane1);

      const submitted = await mgr1.submitPlan({
        threadId: "thread-wf-1",
        baseCwd: repo,
        summary: "JWT rollout plan",
        planFile: "featurePlan.md",
      });
      expect(submitted.status).toBe("suspended");
      expect(submitted.pending.title).toBe("Auth Rollout");
      expect(submitted.pending.markdown).toContain("Add JWT guard");
      expect(readFileSync(join(brainDir("thread-wf-1"), "implementation_plan.md"), "utf8")).toContain("Auth Rollout");
      expect(existsSync(join(repo, product.dataFolderName, "workflow", "plan.md"))).toBe(false);
      runId = submitted.runId;
    } finally {
      closeStorage(opened1);
    }

    // Reopen fresh storage simulating Electron restart before user clicks Approve
    const opened2 = await openTempBrainDb(dbFile);
    try {
      const b2 = createBrainStorageFromDriver(opened2.driver);
      const lane2 = new SignalLane(b2.signals);
      const goals2 = new DurableGoalStore(b2.threadState);
      const mgr2 = new PlanApprovalManager(b2.workflows, b2.threadState, new PlanApprovalBridge(goals2, lane2), lane2);

      const pending = mgr2.getPendingPlan("thread-wf-1");
      expect(pending?.runId).toBe(runId);

      const resumed = await mgr2.resumeLatestForThread("thread-wf-1", { decision: "approved" });
      expect(resumed?.decision).toBe("approved");
      expect(resumed?.goalId).toBeTruthy();
      expect(mgr2.getPendingPlan("thread-wf-1")).toBeNull();
      expect(goals2.getObjective("thread-wf-1")?.status).toBe("active");
      const meta = JSON.parse(readFileSync(join(brainDir("thread-wf-1"), "planMeta.json"), "utf8")) as { approved?: boolean };
      expect(meta.approved).toBe(true);

      const pendingSignals = await lane2.drainPendingForRun("thread-wf-1", "verify-approve");
      expect(pendingSignals.some((s) => (s.payload as { tagName?: string }).tagName === "planApproved")).toBe(true);
    } finally {
      closeStorage(opened2);
    }
  });

  it("handles revise/reject decisions and blocks workspace path escapes", async () => {
    const dir = makeTempDir("app-plan-sec-");
    const dbFile = join(dir, "brain.sqlite");
    const repo = join(dir, "repo");
    mkdirSync(repo, { recursive: true });
    writeFileSync(join(dir, "outside.md"), "# Secret outside workspace\n", "utf8");

    const opened = await openTempBrainDb(dbFile);
    try {
      const b = createBrainStorageFromDriver(opened.driver);
      const lane = new SignalLane(b.signals);
      const goals = new DurableGoalStore(b.threadState);
      const mgr = new PlanApprovalManager(b.workflows, b.threadState, new PlanApprovalBridge(goals, lane), lane);

      await expect(
        mgr.submitPlan({
          threadId: "thread-sec",
          baseCwd: repo,
          planFile: "../outside.md",
        }),
      ).rejects.toThrow(/escapes workspace/i);

      await mgr.submitPlan({
        threadId: "thread-rev",
        baseCwd: repo,
        markdown: "# V1 Plan\nDetails\n",
      });
      const rev = await mgr.resumeLatestForThread("thread-rev", {
        decision: "revise",
        feedback: "Keep backward compatibility",
      });
      expect(rev?.decision).toBe("revise");
      expect(rev?.feedback).toBe("Keep backward compatibility");
      const revSignals = await lane.drainPendingForRun("thread-rev", "verify-rev");
      expect(revSignals.some((s) => (s.payload as { tagName?: string }).tagName === "planRevisionRequested")).toBe(true);

      await mgr.submitPlan({
        threadId: "thread-rej",
        baseCwd: repo,
        markdown: "# V2 Plan\nDetails\n",
      });
      const rej = await mgr.resumeLatestForThread("thread-rej", { decision: "rejected" });
      expect(rej?.decision).toBe("rejected");
      expect(mgr.getPendingPlan("thread-rej")).toBeNull();
    } finally {
      closeStorage(opened);
    }
  });

  it("registers submitPlan on BrainAgentController, fires callback, and preserves in plan mode", async () => {
    const dir = makeTempDir("app-plan-ctrl-");
    const dbFile = join(dir, "brain.sqlite");
    const repo = join(dir, "repo");
    mkdirSync(repo, { recursive: true });

    const opened = await openTempBrainDb(dbFile);
    try {
      const b = createBrainStorageFromDriver(opened.driver);
      const onPlanSubmitted = vi.fn();
      const controller = new BrainAgentController({
        storage: b,
        onPlanSubmitted,
      });

      const registeredTools = new Map<
        string,
        { execute: (id: string, params: Record<string, unknown>, sig: unknown, upd: unknown, ctx: unknown) => Promise<unknown> }
      >();
      const fakePi = {
        registerTool(def: {
          name: string;
          execute: (id: string, params: Record<string, unknown>, sig: unknown, upd: unknown, ctx: unknown) => Promise<unknown>;
        }) {
          registeredTools.set(def.name, def);
        },
        on() {
          // noop
        },
      } as unknown as ExtensionAPI;

      controller.registerExtension(fakePi, repo);
      const submitPlanTool = registeredTools.get("submitPlan");
      expect(submitPlanTool).toBeDefined();

      const res = (await submitPlanTool!.execute(
        "tc-1",
        { title: "Migration Plan", markdown: "# Migration\n1. Run step A\n" },
        undefined,
        undefined,
        { sessionManager: { getSessionId: () => "sess-ctrl" }, cwd: repo },
      )) as { details: { status: string; runId: string } };

      expect(res.details.status).toBe("awaitingApproval");
      expect(onPlanSubmitted).toHaveBeenCalledTimes(1);
      expect(filterToolsForMode(["submitPlan", "edit"], "plan")).toEqual(["submitPlan"]);
    } finally {
      closeStorage(opened);
    }
  });

  it("signals clarification on vague write requests, stays quiet on clear/read-only prompts, and enforces impact analysis", async () => {
    expect(assessPromptClarityAndImpact("Build an auth system")).toMatchObject({
      needsClarification: true,
    });
    expect(assessPromptClarityAndImpact("Explain how doorbellCoordinator.ts drains followUps")).toEqual({
      needsClarification: false,
      needsImpactAnalysis: false,
      reasons: [],
    });
    expect(assessPromptClarityAndImpact("Fix typo in src/app/foo.ts line 12")).toEqual({
      needsClarification: false,
      needsImpactAnalysis: false,
      reasons: [],
    });
    expect(
      assessPromptClarityAndImpact("Refactor the shared IPC protocol and SQLite schema across all workspace controllers"),
    ).toMatchObject({
      needsClarification: false,
      needsImpactAnalysis: true,
    });

    const dir = makeTempDir("app-clarify-gate-");
    const opened = await openTempBrainDb(join(dir, "brain.sqlite"));
    try {
      const b = createBrainStorageFromDriver(opened.driver);
      const lane = new SignalLane(b.signals);
      const processor = createClarifierAndImpactGateProcessor();

      await processor.processInput!({
        sessionId: "s1",
        threadId: "s1",
        cwd: dir,
        runId: "r1",
        retryCount: 0,
        signalLane: lane,
        abort: (() => {
          throw new Error("unexpected abort");
        }) as never,
        state: {},
        systemPrompt: "",
        prompt: "Refactor the backend auth dashboard",
        messages: [],
      });

      const signals = await lane.drainPendingForRun("s1", "verify-clarify");
      const tags = signals.map((s) => (s.payload as { tagName?: string }).tagName);
      expect(tags).toContain("clarificationAdvised");
      expect(tags).toContain("impactAnalysisRequired");
    } finally {
      closeStorage(opened);
    }
  });

  it("syncs brain/<sessionId>/task.md whenever TaskService adds or updates tasks", async () => {
    const dir = makeTempDir("app-task-sync-");
    process.env.APP_AGENT_DIR = join(dir, "runtime");
    const dbFile = join(dir, "app.sqlite");
    const catalog = new TaskCatalog({ databasePath: dbFile });
    try {
      const svc = new TaskService(catalog);

      const added = await svc.add("thread-task-sync", "Audit security boundary");
      const taskMd1 = readFileSync(join(brainDir("thread-task-sync"), "task.md"), "utf8");
      expect(taskMd1).toContain("[ ] Audit security boundary");

      await svc.update("thread-task-sync", added.id, { status: "completed" });
      const taskMd2 = readFileSync(join(brainDir("thread-task-sync"), "task.md"), "utf8");
      expect(taskMd2).toContain("[x] Audit security boundary");
    } finally {
      await catalog.close();
    }
  });
});

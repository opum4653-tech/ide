/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { closeStorage, openStorage, type OpenStorageResult } from "@app/storage";
import { afterEach, describe, expect, it, vi } from "vitest";
import { filterToolsForMode } from "../../../../node/tools/router/catalog";
import { BrainAgentController } from "../../../../node/brain/controller/agentController";
import { createTaskStateProcessor, DELTA_SNAPSHOT_CAP, TASK_STATE_SIGNAL_ID } from "../../../../node/brain/processors/taskProcessor";
import { createBrainStorageFromDriver } from "../../../../node/brain/runtimeStore";
import type { SendStateSignalOptions, SignalLane } from "../../../../node/brain/signals/signalLane";
import { TaskGraphStore, validateTaskDag } from "../../../../node/brain/workflows/taskGraph";

const tempDirs: string[] = [];

async function makeTempStorage(): Promise<OpenStorageResult> {
  const dir = mkdtempSync(join(tmpdir(), "app-taskgraph-"));
  tempDirs.push(dir);
  return openStorage({ filePath: join(dir, "brain.sqlite"), appVersion: "test" });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("P2.2 TaskGraph DAG & TaskStateProcessor", () => {
  it("persists deterministic IDs in SQLite and enforces DAG + blockedBy dependency gates", async () => {
    const opened = await makeTempStorage();
    try {
      const bundle = createBrainStorageFromDriver(opened.driver);
      const store = new TaskGraphStore(bundle.threadState);

      const writeRes = await store.writeTasks("thread-dag", [
        { content: "Design schema", activeForm: "Designing schema", status: "in_progress" },
        { content: "Implement API", activeForm: "Implementing API", status: "pending", blockedBy: ["task_design_schema"] },
        { content: "Write tests", activeForm: "Writing tests", status: "pending", blockedBy: ["task_implement_api"] },
      ]);

      expect(writeRes.isError).toBe(false);
      expect(writeRes.tasks.map((t) => t.id)).toEqual([
        "task_design_schema",
        "task_implement_api",
        "task_write_tests",
      ]);

      // Reject self-dependency and cyclic DAGs before persisting
      const selfDepErr = validateTaskDag([
        { id: "a", content: "A", activeForm: "A", status: "pending", blockedBy: ["a"] },
      ]);
      expect(selfDepErr).toContain("cannot depend on itself");

      const cycleWrite = await store.writeTasks("thread-dag", [
        { id: "a", content: "A", activeForm: "A", status: "pending", blockedBy: ["b"] },
        { id: "b", content: "B", activeForm: "B", status: "pending", blockedBy: ["a"] },
      ]);
      expect(cycleWrite.isError).toBe(true);
      expect(cycleWrite.content).toContain("cycle");

      // Blocked task cannot start or complete until its dependency finishes
      const blockedStart = await store.updateTask("thread-dag", {
        id: "task_implement_api",
        status: "in_progress",
      });
      expect(blockedStart.isError).toBe(true);
      expect(blockedStart.content).toContain("blocked by incomplete task(s)");

      // Completing dependency unblocks task_implement_api
      const doneFirst = await store.completeTask("thread-dag", "task_design_schema");
      expect(doneFirst.isError).toBe(false);

      const unblockedStart = await store.updateTask("thread-dag", {
        id: "task_implement_api",
        status: "in_progress",
      });
      expect(unblockedStart.isError).toBe(false);
      expect(store.checkTasks("thread-dag").summary).toMatchObject({
        total: 3,
        completed: 1,
        inProgress: 1,
        pending: 1,
        blocked: 1,
        ready: 0,
        allCompleted: false,
      });

      // Rehydrating a fresh TaskGraphStore over the same SQLite ThreadStateStore preserves the graph
      const rehydrated = new TaskGraphStore(bundle.threadState);
      expect(rehydrated.getTasks("thread-dag").map((t) => `${t.id}:${t.status}`)).toEqual([
        "task_design_schema:completed",
        "task_implement_api:in_progress",
        "task_write_tests:pending",
      ]);
    } finally {
      closeStorage(opened);
    }
  });

  it("projects snapshots and delta updates onto SignalLane and recompacts at DELTA_SNAPSHOT_CAP", async () => {
    const opened = await makeTempStorage();
    try {
      const bundle = createBrainStorageFromDriver(opened.driver);
      const store = new TaskGraphStore(bundle.threadState);
      const processor = createTaskStateProcessor(store);

      const emitted: SendStateSignalOptions[] = [];
      const mockLane = {
        sendStateSignal: vi.fn(async (payload: SendStateSignalOptions) => {
          emitted.push(payload);
        }),
      } as unknown as SignalLane;

      await store.writeTasks("thread-sig", [
        { id: "t1", content: "Step 1", activeForm: "Step 1", status: "in_progress" },
      ]);

      const makeArgs = (stepIndex: number) => ({
        sessionId: "thread-sig",
        threadId: "thread-sig",
        cwd: "C:/repo",
        runId: "run-1",
        retryCount: 0,
        stepIndex,
        messages: [],
        signalLane: mockLane,
        abort: (() => {
          throw new Error("abort unexpected");
        }) as never,
        state: {} as Record<string, unknown>,
      });

      // First emission is a snapshot
      await processor.processInputStep!(makeArgs(0));
      expect(emitted).toHaveLength(1);
      expect(emitted[0]!.stateId).toBe(TASK_STATE_SIGNAL_ID);
      expect(emitted[0]!.mode).toBe("snapshot");
      expect(emitted[0]!.tagName).toBe("currentTaskList");

      // Zero change emits nothing
      await processor.processInputStep!(makeArgs(1));
      expect(emitted).toHaveLength(1);

      // Next DELTA_SNAPSHOT_CAP mutations emit deltas
      for (let i = 1; i <= DELTA_SNAPSHOT_CAP; i += 1) {
        await store.updateTask("thread-sig", { id: "t1", activeForm: `Pass ${i}` });
        await processor.processInputStep!(makeArgs(i + 1));
      }
      expect(emitted).toHaveLength(1 + DELTA_SNAPSHOT_CAP);
      for (let i = 1; i <= DELTA_SNAPSHOT_CAP; i += 1) {
        expect(emitted[i]!.mode).toBe("delta");
        expect(emitted[i]!.tagName).toBe("taskListUpdate");
      }

      // Mutation DELTA_SNAPSHOT_CAP + 1 recompacts back into a full snapshot
      await store.updateTask("thread-sig", { id: "t1", activeForm: "Recompact pass" });
      await processor.processInputStep!(makeArgs(DELTA_SNAPSHOT_CAP + 2));
      expect(emitted).toHaveLength(2 + DELTA_SNAPSHOT_CAP);
      expect(emitted.at(-1)!.mode).toBe("snapshot");
      expect(emitted.at(-1)!.tagName).toBe("currentTaskList");

      // invalidateSnapshot forces snapshot even with a single edit afterward
      await store.updateTask("thread-sig", { id: "t1", activeForm: "Delta after snapshot" });
      await processor.processInputStep!(makeArgs(DELTA_SNAPSHOT_CAP + 3));
      expect(emitted.at(-1)!.mode).toBe("delta");

      processor.invalidateSnapshot("thread-sig");
      await store.updateTask("thread-sig", { id: "t1", status: "completed" });
      await processor.processInputStep!(makeArgs(DELTA_SNAPSHOT_CAP + 4));
      expect(emitted.at(-1)!.mode).toBe("snapshot");
    } finally {
      closeStorage(opened);
    }
  });

  it("registers canonical taskManage via BrainAgentController and honors mode filters", async () => {
    const opened = await makeTempStorage();
    try {
      const bundle = createBrainStorageFromDriver(opened.driver);
      const controller = new BrainAgentController({
        storage: bundle,
        modelInvoker: vi.fn(async () => '{"decision":"done","reason":"Done"}'),
        dispatchFollowUp: vi.fn(async () => undefined),
      });

      const tools = new Map<string, { name: string; execute: (id: string, p: Record<string, unknown>, s: unknown, u: unknown, c: unknown) => Promise<{ details: Record<string, unknown> }> }>();
      const fakePi = {
        registerTool(def: { name: string; execute: (id: string, p: Record<string, unknown>, s: unknown, u: unknown, c: unknown) => Promise<{ details: Record<string, unknown> }> }) {
          tools.set(def.name, def);
        },
        on() {
          // noop
        },
      } as unknown as ExtensionAPI;

      controller.registerExtension(fakePi, process.cwd());
      expect(tools.has("taskManage")).toBe(true);
      expect(tools.has("taskWrite")).toBe(false);
      expect(tools.has("taskUpdate")).toBe(false);

      const writeRes = await tools.get("taskManage")!.execute("t-w", {
        action: "write",
        tasks: [{ id: "step-1", content: "Inspect runtime", status: "in_progress" }],
      }, undefined, undefined, { sessionId: "sess-tm" });
      expect(writeRes.details.ok).toBe(true);

      const completeRes = await tools.get("taskManage")!.execute("t-c", {
        action: "complete",
        id: "step-1",
      }, undefined, undefined, { sessionId: "sess-tm" });
      expect(completeRes.details.ok).toBe(true);

      const askAllowed = filterToolsForMode(["taskManage", "read"], "ask");
      expect(askAllowed).toEqual(["read"]);

      const planAllowed = filterToolsForMode(["taskManage", "edit"], "plan");
      expect(planAllowed).toEqual(["taskManage"]);
    } finally {
      closeStorage(opened);
    }
  });
});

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
import { resetWorkingMemory } from "../../../../../../code/electronMain/host/context/sessionTracker";
import { createBrainStorageFromDriver } from "../../../../node/brain/runtimeStore";
import { BrainAgentController } from "../../../../node/brain/controller/agentController";
import { resolveAllowedToolsForMode } from "../../../../node/brain/controller/modePolicy";

const tempDirs: string[] = [];

async function makeTempStorage(): Promise<OpenStorageResult> {
  const dir = mkdtempSync(join(tmpdir(), "app-brain-p5-"));
  tempDirs.push(dir);
  return openStorage({ filePath: join(dir, "brain.sqlite"), appVersion: "test" });
}

afterEach(() => {
  resetWorkingMemory("C:/repo");
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Phase 5 BrainAgentController Orchestration", () => {
  it("approves plan -> starts Goal -> auto-continues via judge -> marks done, and adopts orphan tasks", async () => {
    const opened = await makeTempStorage();
    try {
      const bundle = createBrainStorageFromDriver(opened.driver);
      const orphan = await bundle.ops.createTask({
        sessionId: "sess-1",
        threadId: "sess-1",
        kind: "test",
        title: "Prior run test suite",
        status: "running",
      });

      const followUps: Array<{ sessionId: string; text: string }> = [];
      const goalEvents: Array<string | undefined> = [];
      const decisions = [
        '{"decision":"continue","reason":"Run final verification check"}',
        '{"decision":"done","reason":"Plan fully executed and verified"}',
      ];

      const controller = new BrainAgentController({
        storage: bundle,
        modelInvoker: vi.fn(async () => decisions.shift() ?? '{"decision":"done","reason":"Done"}'),
        dispatchFollowUp: async (sessionId, text) => {
          followUps.push({ sessionId, text });
        },
        onGoalEvent: (ev) => goalEvents.push(ev.goal?.status),
      });

      await controller.bootRecover();
      expect(bundle.ops.getTask(orphan.taskId)?.status).toBe("failed");

      // Mode filtering leaves plan mode read-only (+ planSet/taskSet)
      const planTools = resolveAllowedToolsForMode(["read", "edit", "write", "bash", "planSet", "grep"], "plan");
      expect(planTools).toContain("read");
      expect(planTools).toContain("planSet");
      expect(planTools).not.toContain("edit");
      expect(planTools).not.toContain("bash");

      // Approve plan -> activates goal + reactive signal
      const approved = await controller.planApproval.onPlanApproved({
        threadId: "sess-1",
        planTitle: "Brain Rollout",
        planText: "# Brain Rollout\n1. Implement Brain\n2. Run tests",
        startAsGoal: true,
        maxRuns: 5,
      });
      expect(approved.goal?.status).toBe("active");

      const handlers = new Map<string, Array<(ev: unknown, ctx: unknown) => Promise<unknown> | unknown>>();
      const fakePi = {
        on(event: string, fn: (ev: unknown, ctx: unknown) => unknown) {
          const list = handlers.get(event) ?? [];
          list.push(fn);
          handlers.set(event, list);
        },
        registerTool: vi.fn(),
      } as unknown as ExtensionAPI;

      controller.registerExtension(fakePi, "C:/repo");
      const ctx = { cwd: "C:/repo", sessionManager: { getSessionId: () => "sess-1" } };

      await handlers.get("agent_start")![0]!({ type: "agent_start" }, ctx);
      await handlers.get("before_agent_start")![0]!({ type: "before_agent_start", prompt: "go", systemPrompt: "sys" }, ctx);
      await handlers.get("agent_end")![0]!(
        { type: "agent_end", messages: [{ role: "assistant", content: [{ type: "text", text: "Step 1 done" }] }] },
        ctx,
      );
      await handlers.get("agent_settled")![0]!({ type: "agent_settled" }, ctx);
      expect(followUps).toHaveLength(1);
      expect(followUps[0]!.text).toContain("Run final verification check");

      await handlers.get("agent_start")![0]!({ type: "agent_start" }, ctx);
      await handlers.get("agent_end")![0]!(
        { type: "agent_end", messages: [{ role: "assistant", content: [{ type: "text", text: "Verified!" }] }] },
        ctx,
      );
      await handlers.get("agent_settled")![0]!({ type: "agent_settled" }, ctx);
      expect(controller.goalStore.getObjective("sess-1")?.status).toBe("done");
      expect(goalEvents).toEqual(["active", "done"]);

      // Forked subagent inherits working memory & OM cleanly
      await controller.workingMemory.update("sess-1", { activeFocus: "Verification", appendNote: "All tests green" });
      const forked = await controller.subagents.prepareContext({
        parentThreadId: "sess-1",
        forked: true,
        taskPrompt: "Double check types",
      });
      expect(forked.forked).toBe(true);
      expect(forked.systemContextBlock).toContain("All tests green");
      expect(forked.systemContextBlock).toContain("<delegatedTask>");

      controller.dispose();
    } finally {
      await closeStorage(opened);
    }
  });

  it("skips post-turn evaluators and follow-up retries when turn ended with error or aborted", async () => {
    const opened = await makeTempStorage();
    try {
      const bundle = createBrainStorageFromDriver(opened.driver);
      const followUps: Array<{ sessionId: string; text: string }> = [];
      const modelInvoker = vi.fn(async () => '{"decision":"continue","reason":"Should not run"}');
      const controller = new BrainAgentController({
        storage: bundle,
        modelInvoker,
        dispatchFollowUp: async (sessionId, text) => {
          followUps.push({ sessionId, text });
        },
      });

      await controller.goalStore.setObjective("sess-abort", { objective: "Finish task", maxRuns: 3 });

      const handlers = new Map<string, Array<(ev: unknown, ctx: unknown) => Promise<unknown> | unknown>>();
      const fakePi = {
        on(event: string, fn: (ev: unknown, ctx: unknown) => unknown) {
          const list = handlers.get(event) ?? [];
          list.push(fn);
          handlers.set(event, list);
        },
        registerTool: vi.fn(),
      } as unknown as ExtensionAPI;

      controller.registerExtension(fakePi, "C:/repo");
      const ctx = { cwd: "C:/repo", sessionManager: { getSessionId: () => "sess-abort" } };

      await handlers.get("agent_start")![0]!({ type: "agent_start" }, ctx);
      await handlers.get("agent_end")![0]!(
        {
          type: "agent_end",
          messages: [{ role: "assistant", stopReason: "error", errorMessage: "terminated", content: [] }],
        },
        ctx,
      );
      await handlers.get("agent_settled")![0]!({ type: "agent_settled", aborted: false }, ctx);

      await handlers.get("agent_start")![0]!({ type: "agent_start" }, ctx);
      await handlers.get("agent_end")![0]!(
        {
          type: "agent_end",
          messages: [{ role: "assistant", stopReason: "stop", content: [{ type: "text", text: "partial" }] }],
        },
        ctx,
      );
      await handlers.get("agent_settled")![0]!({ type: "agent_settled", aborted: true }, ctx);

      expect(followUps).toHaveLength(0);
      expect(modelInvoker).not.toHaveBeenCalled();
      controller.dispose();
    } finally {
      await closeStorage(opened);
    }
  });
});

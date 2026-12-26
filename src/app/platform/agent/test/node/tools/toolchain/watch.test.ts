/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExtensionAPI, ToolDefinition } from "@earendil-works/pi-coding-agent";
import { __setWatchTestingHooksForTest, registerWatchTools } from "../../../../node/tools/toolchain/tasks/watch";

function buildTools(cwd = "C:/repo"): Map<string, ToolDefinition> {
  const registered = new Map<string, ToolDefinition>();
  const pi = {
    registerTool: (def: ToolDefinition) => registered.set(def.name, def),
  } as unknown as ExtensionAPI;
  registerWatchTools(pi, cwd);
  return registered;
}

describe("Post-push watchStart / watchStatus / watchStop tools", () => {
  afterEach(() => {
    __setWatchTestingHooksForTest({ bridge: null, runCommand: null, fetchImpl: null });
  });

  it("monitors command status and triggers reactive wakeup when failPattern matches", async () => {
    const notifications: Array<{ label: string; status: string; summary: string }> = [];
    let taskDone!: Promise<unknown>;
    __setWatchTestingHooksForTest({
      runCommand: vi.fn(async () => ({
        exitCode: 0,
        output: "Workflow build-and-deploy conclusion=failure on step test",
      })),
      bridge: {
        launchTask: async (input) => {
          const controller = new AbortController();
          taskDone = input.run(controller.signal);
          return { taskId: "task-1" };
        },
        cancelTask: async () => true,
        notifyWatchUpdate: async (_threadId, label, status, summary) => {
          notifications.push({ label, status, summary });
        },
      },
    });

    const tools = buildTools();
    const startRes = await tools.get("watchStart")!.execute(
      "tc-w1",
      {
        kind: "command",
        label: "CI build pipeline",
        command: "gh run list --limit 1",
        failPattern: "conclusion=failure",
        intervalSeconds: 5,
        maxChecks: 3,
      },
      undefined,
      undefined,
      { cwd: "C:/repo" } as never,
    );

    const watchId = (startRes.details as { watch: { watchId: string } }).watch.watchId;
    await taskDone;

    expect(notifications.length).toBe(1);
    expect(notifications[0]!.status).toBe("failed");
    expect(notifications[0]!.summary).toContain("Matched failPattern");

    const statusRes = await tools.get("watchStatus")!.execute("tc-w2", { watchId }, undefined, undefined, {} as never);
    expect((statusRes.details as { watch: { status: string } }).watch.status).toBe("failed");
  });

  it("monitors HTTP endpoints and detects ready state", async () => {
    const notifications: Array<{ status: string }> = [];
    let taskDone!: Promise<unknown>;
    __setWatchTestingHooksForTest({
      fetchImpl: vi.fn(async () => ({
        status: 200,
        text: async () => '{"status":"healthy"}',
      })) as unknown as typeof fetch,
      bridge: {
        launchTask: async (input) => {
          taskDone = input.run(new AbortController().signal);
          return { taskId: "task-2" };
        },
        cancelTask: async () => true,
        notifyWatchUpdate: async (_threadId, _label, status) => {
          notifications.push({ status });
        },
      },
    });

    const tools = buildTools();
    await tools.get("watchStart")!.execute(
      "tc-h1",
      {
        kind: "http",
        label: "Deploy health check",
        url: "http://localhost:8080/health",
        completePattern: "healthy",
        intervalSeconds: 5,
      },
      undefined,
      undefined,
      {} as never,
    );
    await taskDone;
    expect(notifications).toEqual([{ status: "matched" }]);
  });

  it("cancels active watches cleanly via watchStop", async () => {
    const cancelTask = vi.fn(async () => true);
    __setWatchTestingHooksForTest({
      runCommand: vi.fn(async () => ({ exitCode: 0, output: "in_progress" })),
      bridge: {
        launchTask: async (input) => {
          void input.run(new AbortController().signal);
          return { taskId: "task-cancel-1" };
        },
        cancelTask,
        notifyWatchUpdate: async () => undefined,
      },
    });

    const tools = buildTools();
    const startRes = await tools.get("watchStart")!.execute(
      "tc-s1",
      { kind: "command", label: "Pending deploy", command: "echo running", intervalSeconds: 60 },
      undefined,
      undefined,
      {} as never,
    );
    const watchId = (startRes.details as { watch: { watchId: string } }).watch.watchId;
    const stopRes = await tools.get("watchStop")!.execute("tc-s2", { watchId }, undefined, undefined, {} as never);
    expect((stopRes.details as { stopped: number }).stopped).toBe(1);
    expect(cancelTask).toHaveBeenCalledWith("task-cancel-1");
  });
});

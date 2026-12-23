/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SessionRunCoordinator,
  getSessionRunCoordinator,
  resetSessionRunCoordinatorForTests,
} from "../doorbellCoordinator";
import { casdoorAuth } from "../../../../../../src/app/code/electronMain/casdoor/casdoorAuth";
import { casdoorResources } from "../../../../../../src/app/code/electronMain/casdoor/casdoorResources";
import { createDefaultAgentHostState } from "../../../../main/src/core/defaultState";
import { abort, installAgentPrompt, prompt } from "../../../../main/src/agentPrompt";

describe("Doorbell SessionRunCoordinator", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetSessionRunCoordinatorForTests();
  });

  it("serializes same-session turns, gives high priority to user prompts, and coalesces wake bursts", async () => {
    const coordinator = new SessionRunCoordinator();
    const order: string[] = [];

    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const p1 = coordinator.schedule("s1", "schedule", async () => {
      order.push("first:start");
      await firstGate;
      order.push("first:end");
      return 1;
    });

    const pNorm = coordinator.schedule(
      "s1",
      "schedule",
      async () => {
        order.push("normal");
        return 2;
      },
      { priority: "normal" },
    );

    const pHigh = coordinator.schedule(
      "s1",
      "prompt",
      async () => {
        order.push("high");
        return 3;
      },
      { priority: "high" },
    );

    let wakeCalls = 0;
    const w1 = coordinator.wake("s1", async () => {
      wakeCalls += 1;
      order.push("wake");
    });
    const w2 = coordinator.wake("s1", async () => {
      wakeCalls += 1;
      order.push("wake");
    });

    expect(coordinator.isRunning("s1")).toBe(true);
    expect(coordinator.getSnapshot("s1")).toMatchObject({
      state: "running",
      queuedCount: 2,
      hasPendingWake: true,
    });

    releaseFirst();
    await expect(Promise.all([p1, pNorm, pHigh, w1, w2])).resolves.toEqual([1, 2, 3, undefined, undefined]);
    await coordinator.awaitIdle("s1");

    expect(order).toEqual(["first:start", "first:end", "high", "normal", "wake"]);
    expect(wakeCalls).toBe(1);
    expect(coordinator.getSnapshot("s1").state).toBe("idle");
  });

  it("interrupts active runs cleanly and rejects queued turns on agentPrompt.abort()", async () => {
    vi.spyOn(casdoorAuth, "status").mockReturnValue({
      status: "configuration_needed",
      config: { configured: false },
      identity: null,
      tenantContext: { activeTenantId: undefined, availableTenantIds: [] },
    } as unknown as ReturnType<typeof casdoorAuth.status>);
    vi.spyOn(casdoorResources, "assertRuntimePolicy").mockResolvedValue(null);
    vi.spyOn(casdoorResources, "assertAiModelCapability").mockResolvedValue();

    let releaseSessionPrompt!: () => void;
    const blockPrompt = new Promise<void>((resolve) => {
      releaseSessionPrompt = resolve;
    });
    const sessionAbort = vi.fn(async () => {
      releaseSessionPrompt();
    });
    const sessionPrompt = vi.fn(async () => {
      await blockPrompt;
    });

    const state = createDefaultAgentHostState();
    state.extensionsBound = Promise.resolve();
    state.session = {
      sessionId: "sess-doorbell",
      model: { provider: "openai", id: "gpt-4o" },
      getSessionStats: () => ({ tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }),
      prompt: sessionPrompt,
      abort: sessionAbort,
    } as never;

    installAgentPrompt({
      state,
      emitPluginEvent: () => undefined,
      emitRendererEvent: () => undefined,
      publicQueueItems: () => [],
    });

    const first = prompt("turn one", { sessionId: "sess-doorbell" });
    await vi.waitFor(() => expect(sessionPrompt).toHaveBeenCalledTimes(1));

    const queued = prompt("turn two", { sessionId: "sess-doorbell" });
    expect(getSessionRunCoordinator().getSnapshot("sess-doorbell").queuedCount).toBe(1);

    await abort({ sessionId: "sess-doorbell" });

    await expect(first).rejects.toThrow("User aborted");
    await expect(queued).rejects.toThrow("User aborted");
    expect(sessionPrompt).toHaveBeenCalledTimes(1);
    expect(sessionAbort).toHaveBeenCalledTimes(1);
    expect(getSessionRunCoordinator().getSnapshot("sess-doorbell").state).toBe("idle");
  });
});

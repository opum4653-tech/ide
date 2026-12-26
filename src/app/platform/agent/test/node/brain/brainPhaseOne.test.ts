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
import { createBrainPipeline } from "../../../node/brain/processors/ninsorAgentHookBridge";
import { createProcessorAbort, ProcessorRunner } from "../../../node/brain/processors/processorRunner";
import { TripWireRetryTracker } from "../../../node/brain/processors/tripWire";
import { createBrainStorageFromDriver } from "../../../node/brain/runtimeStore";
import { formatSignalForContext, SignalLane } from "../../../node/brain/signals/signalLane";

const tempDirs: string[] = [];

async function makeTempStorage(): Promise<OpenStorageResult> {
  const dir = mkdtempSync(join(tmpdir(), "app-brain-p1-"));
  tempDirs.push(dir);
  return openStorage({ filePath: join(dir, "brain.sqlite"), appVersion: "test" });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Phase 1 SignalLane, ProcessorRunner, TripWire & ninsorAgentHookBridge", () => {
  it("deduplicates state signals by cacheKey and formats while-active user signals", async () => {
    const opened = await makeTempStorage();
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const lane = new SignalLane(storage.signals);

      const s1 = await lane.sendStateSignal({
        threadId: "t1",
        stateId: "goal",
        cacheKey: "v1",
        contents: "Objective: build brain",
      });
      const s2 = await lane.sendStateSignal({
        threadId: "t1",
        stateId: "goal",
        cacheKey: "v1",
        contents: "Objective: build brain",
      });
      expect(s1.deduped).toBe(false);
      expect(s2.deduped).toBe(true);

      await lane.sendSignal({
        threadId: "t1",
        category: "user",
        transient: true,
        contents: "Also check Windows paths",
      });

      const drained = await lane.drainPendingForRun("t1", "run-1");
      expect(drained).toHaveLength(2);
      expect(formatSignalForContext(drained[0]!)).toContain("<stateSignal");
      expect(formatSignalForContext(drained[1]!)).toContain('delivery="while-active"');

      const ack = await lane.acknowledgeRun("run-1");
      expect(ack).toEqual({ consumed: 1, deletedTransient: 1 });
    } finally {
      await closeStorage(opened);
    }
  });

  it("catches TripWire, fires onViolation, and enforces bounded retry counts", async () => {
    const onViolation = vi.fn();
    const runner = new ProcessorRunner([
      {
        id: "guard",
        onViolation,
        processOutputStep(args) {
          if (args.stepIndex === 0) {
            args.abort("Missing citation", { retry: true, metadata: { code: "NO_CITE" } });
          }
        },
      },
    ]);

    const outcome = await runner.runProcessOutputStep(
      { sessionId: "s1", threadId: "t1", cwd: "C:/repo", runId: "r1", retryCount: 0, state: {} },
      {
        assistantMessage: {
          role: "assistant",
          content: [{ type: "text", text: "Done" }],
          api: "openai-responses",
          provider: "openai",
          model: "gpt-5",
          usage: {
            input: 0,
            output: 0,
            cacheRead: 0,
            cacheWrite: 0,
            totalTokens: 0,
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
          },
          stopReason: "stop",
          timestamp: Date.now(),
        },
        toolResultCount: 0,
        stepIndex: 0,
      },
    );

    expect(outcome.aborted).toBe(true);
    if (outcome.aborted) {
      expect(outcome.retry).toBe(true);
      expect(outcome.reason).toBe("Missing citation");
      expect(outcome.processorId).toBe("guard");
    }
    expect(onViolation).toHaveBeenCalledTimes(1);

    const tracker = new TripWireRetryTracker(2);
    expect(tracker.canRetry("s1")).toBe(true);
    tracker.consumeRetry("s1");
    tracker.consumeRetry("s1");
    expect(tracker.canRetry("s1")).toBe(false);
    expect(() => createProcessorAbort("p1")("stop")).toThrow("stop");
  });

  it("bridges pi ExtensionAPI context drain and TripWire retry via agent_settled followUp", async () => {
    const opened = await makeTempStorage();
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const handlers = new Map<string, Array<(ev: unknown, ctx: unknown) => Promise<unknown> | unknown>>();
      const followUps: Array<{ sessionId: string; text: string }> = [];

      const fakePi = {
        on(event: string, fn: (ev: unknown, ctx: unknown) => unknown) {
          const list = handlers.get(event) ?? [];
          list.push(fn);
          handlers.set(event, list);
        },
      } as unknown as ExtensionAPI;

      const pipeline = createBrainPipeline({
        storage,
        maxTripWireRetries: 1,
        dispatchFollowUp: async (sessionId, text) => {
          followUps.push({ sessionId, text });
        },
      });
      (pipeline as unknown as { attach: (ninsorAgent: ExtensionAPI, cwd: string) => void }).attach(fakePi, "C:/repo");

      const lane = await pipeline.getSignalLane();
      await lane.sendSignal({
        threadId: "sess-1",
        category: "reactive",
        transient: true,
        contents: "Background lint finished with 0 warnings",
      });

      const ctx = { cwd: "C:/repo", sessionManager: { getSessionId: () => "sess-1" } };
      await handlers.get("agent_start")![0]!({ type: "agent_start" }, ctx);

      const contextRes = (await handlers.get("context")![0]!(
        { type: "context", messages: [{ role: "user", content: "Fix bug", timestamp: 1 }] },
        ctx,
      )) as { messages?: Array<{ content: unknown }> } | undefined;

      expect(contextRes?.messages).toHaveLength(2);
      expect(String(contextRes?.messages?.[1]?.content)).toContain("<reactiveSignal>");

      // Empty assistant response triggers TrailingAssistantGuard TripWire -> retry followUp
      await handlers.get("turn_end")![0]!(
        {
          type: "turn_end",
          turnIndex: 0,
          message: { role: "assistant", content: [], stopReason: "stop" },
          toolResults: [],
        },
        ctx,
      );
      await handlers.get("agent_settled")![0]!({ type: "agent_settled" }, ctx);
      expect(followUps).toHaveLength(1);
      expect(followUps[0]!.text).toContain("[TripWire Corrective Retry]");
    } finally {
      await closeStorage(opened);
    }
  });
});

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { closeStorage, openStorage, type OpenStorageResult } from "@app/storage";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveArchitectEditorPair } from "../../../../../../code/electronMain/host/composition/modelRouting";
import { buildComposedAgentSystemPrompt } from "../../../../../../code/electronMain/host/context/promptBuilder";
import {
  getAgentRuntimeConfig,
  resetAgentRuntimeConfigCacheForTest,
  updateAgentRuntimeConfig,
} from "../../../../node/host/core/agentRuntimeConfig";
import { DurableGoalStore } from "../../../../node/brain/goal/goalStore";
import { createBrainStorageFromDriver } from "../../../../node/brain/runtimeStore";
import { SignalLane } from "../../../../node/brain/signals/signalLane";
import { TaskGraphStore } from "../../../../node/brain/workflows/taskGraph";
import { analyzeStuckSteps, createStuckDetectorProcessor } from "../../../../node/brain/processors/stuckDetector";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function makeTempStorage(): Promise<OpenStorageResult> {
  return openStorage({ filePath: join(makeTempDir("app-stuck-"), "brain.sqlite"), appVersion: "test" });
}

function assistantToolCallMsg(name: string, args: Record<string, unknown>): AgentMessage {
  return {
    role: "assistant",
    content: [{ type: "toolCall", name, arguments: args }],
  } as unknown as AgentMessage;
}

function assistantTextMsg(text: string, errorMessage?: string): AgentMessage {
  return {
    role: "assistant",
    content: [{ type: "text", text }],
    ...(errorMessage ? { stopReason: "error", errorMessage } : {}),
  } as unknown as AgentMessage;
}

afterEach(() => {
  resetAgentRuntimeConfigCacheForTest(null);
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("P2.4 5-Mode StuckDetector & Architect/Editor Routing", () => {
  it("detects repeating_action, alternation_oscillation, repeating_error, monologue_loop, and context_overflow_thrash", () => {
    // 1. repeating_action
    const repeated = analyzeStuckSteps([
      { actionSignatures: ["grep:abc"], errorSignatures: [], assistantText: "", toolCallCount: 1, overflowError: false },
      { actionSignatures: ["grep:abc"], errorSignatures: [], assistantText: "", toolCallCount: 1, overflowError: false },
      { actionSignatures: ["grep:abc"], errorSignatures: [], assistantText: "", toolCallCount: 1, overflowError: false },
      { actionSignatures: ["grep:abc"], errorSignatures: [], assistantText: "", toolCallCount: 1, overflowError: false },
    ]);
    expect(repeated).toMatchObject({ stuck: true, mode: "repeating_action" });

    // 2. alternation_oscillation
    const alternating = analyzeStuckSteps([
      { actionSignatures: ["read:1"], errorSignatures: [], assistantText: "", toolCallCount: 1, overflowError: false },
      { actionSignatures: ["edit:2"], errorSignatures: [], assistantText: "", toolCallCount: 1, overflowError: false },
      { actionSignatures: ["read:1"], errorSignatures: [], assistantText: "", toolCallCount: 1, overflowError: false },
      { actionSignatures: ["edit:2"], errorSignatures: [], assistantText: "", toolCallCount: 1, overflowError: false },
      { actionSignatures: ["read:1"], errorSignatures: [], assistantText: "", toolCallCount: 1, overflowError: false },
      { actionSignatures: ["edit:2"], errorSignatures: [], assistantText: "", toolCallCount: 1, overflowError: false },
    ]);
    expect(alternating).toMatchObject({ stuck: true, mode: "alternation_oscillation" });

    // 3. repeating_error
    const errSteps = analyzeStuckSteps([
      { actionSignatures: ["bash:1"], errorSignatures: ["e1"], assistantText: "", toolCallCount: 1, overflowError: false },
      { actionSignatures: ["bash:2"], errorSignatures: ["e1"], assistantText: "", toolCallCount: 1, overflowError: false },
      { actionSignatures: ["bash:3"], errorSignatures: ["e1"], assistantText: "", toolCallCount: 1, overflowError: false },
    ]);
    expect(errSteps).toMatchObject({ stuck: true, mode: "repeating_error" });

    // 4. monologue_loop (active work open + zero tool calls)
    const monologue = analyzeStuckSteps(
      [
        { actionSignatures: [], errorSignatures: [], assistantText: "First I will examine the module.", toolCallCount: 0, overflowError: false },
        { actionSignatures: [], errorSignatures: [], assistantText: "Next step is inspecting the file.", toolCallCount: 0, overflowError: false },
        { actionSignatures: [], errorSignatures: [], assistantText: "Then I will update the handler.", toolCallCount: 0, overflowError: false },
        { actionSignatures: [], errorSignatures: [], assistantText: "Finally I will verify the build.", toolCallCount: 0, overflowError: false },
      ],
      { hasPendingWork: true },
    );
    expect(monologue).toMatchObject({ stuck: true, mode: "monologue_loop" });

    // Conversational varied replies WITHOUT pending work do not false-positive as monologue loop
    const chatOnly = analyzeStuckSteps(
      [
        { actionSignatures: [], errorSignatures: [], assistantText: "Point one explains the parser.", toolCallCount: 0, overflowError: false },
        { actionSignatures: [], errorSignatures: [], assistantText: "Point two compares storage tables.", toolCallCount: 0, overflowError: false },
        { actionSignatures: [], errorSignatures: [], assistantText: "Point three clarifies licensing.", toolCallCount: 0, overflowError: false },
        { actionSignatures: [], errorSignatures: [], assistantText: "Point four summarizes benchmarks.", toolCallCount: 0, overflowError: false },
      ],
      { hasPendingWork: false },
    );
    expect(chatOnly.stuck).toBe(false);

    // 5. context_overflow_thrash
    const overflow = analyzeStuckSteps([
      { actionSignatures: ["read:1"], errorSignatures: [], assistantText: "", toolCallCount: 1, overflowError: true },
      { actionSignatures: ["read:2"], errorSignatures: [], assistantText: "", toolCallCount: 1, overflowError: true },
    ]);
    expect(overflow).toMatchObject({ stuck: true, mode: "context_overflow_thrash" });
  });

  it("emits SignalLane recovery guidance and triggers bounded TripWire retries via processor", async () => {
    const opened = await makeTempStorage();
    try {
      const bundle = createBrainStorageFromDriver(opened.driver);
      const lane = new SignalLane(bundle.signals);
      const goals = new DurableGoalStore(bundle.threadState);
      const tasks = new TaskGraphStore(bundle.threadState);
      await goals.setObjective("t-monologue", { objective: "Finish auth module" });

      const detector = createStuckDetectorProcessor({ goalStore: goals, taskGraph: tasks });
      const abortFn = vi.fn((reason?: string, opts?: unknown) => {
        throw Object.assign(new Error(reason ?? "abort"), { opts });
      });

      const runStep = async (stepIndex: number, retryCount: number, msg: AgentMessage, toolResultCount: number) =>
        detector.processOutputStep!({
          sessionId: "t-monologue",
          threadId: "t-monologue",
          cwd: "C:/repo",
          runId: `r-${stepIndex}`,
          retryCount,
          stepIndex,
          assistantMessage: msg,
          toolResultCount,
          signalLane: lane,
          abort: abortFn as never,
          state: {},
        });

      for (let i = 0; i < 3; i += 1) {
        await runStep(i, 0, assistantTextMsg(`Narrating step ${i}`), 0);
      }
      await expect(runStep(3, 0, assistantTextMsg("Narrating step 3"), 0)).rejects.toThrow(/monologue/i);
      expect(abortFn).toHaveBeenCalledTimes(1);

      const signals = await lane.drainPendingForRun("t-monologue", "verify-stuck");
      expect(signals.some((s) => (s.payload as { tagName?: string }).tagName === "stuckRecoveryGuidance")).toBe(true);

      // Once retryCount >= 2, detector hard-aborts the run (retry: false) instead of looping forever
      await expect(runStep(4, 2, assistantTextMsg("Narrating step 4"), 0)).rejects.toThrow(/monologue/i);
      expect(abortFn).toHaveBeenCalledTimes(2);
      expect((abortFn.mock.calls[1]?.[1] as { retry?: boolean } | undefined)?.retry).toBe(false);

      // Verify cross-turn repeating tool error detection via processInputStep + assistant toolCalls
      detector.resetThread("t-errs");
      for (let i = 0; i < 2; i += 1) {
        await detector.processOutputStep!({
          sessionId: "t-errs",
          threadId: "t-errs",
          cwd: "C:/repo",
          runId: `re-${i}`,
          retryCount: 0,
          stepIndex: i,
          assistantMessage: assistantToolCallMsg("edit", { path: "a.ts", step: i }),
          toolResultCount: 1,
          signalLane: lane,
          abort: abortFn as never,
          state: {},
        });
        await detector.processInputStep!({
          sessionId: "t-errs",
          threadId: "t-errs",
          cwd: "C:/repo",
          runId: `re-${i}`,
          retryCount: 0,
          stepIndex: i + 1,
          signalLane: lane,
          abort: abortFn as never,
          state: {},
          messages: Array.from({ length: i + 1 }, () => ({
            role: "toolResult",
            isError: true,
            content: [{ type: "text", text: "oldText not found in a.ts line 10" }],
          })) as unknown as AgentMessage[],
        });
      }
      await expect(
        detector.processOutputStep!({
          sessionId: "t-errs",
          threadId: "t-errs",
          cwd: "C:/repo",
          runId: "re-2",
          retryCount: 0,
          stepIndex: 2,
          assistantMessage: assistantTextMsg("", "oldText not found in a.ts line 42"),
          toolResultCount: 0,
          signalLane: lane,
          abort: abortFn as never,
          state: {},
        }),
      ).rejects.toThrow(/same tool\/execution error/i);
    } finally {
      closeStorage(opened);
    }
  });

  it("supports architectEditorEnabled & editorModelId routing and prompt injection", async () => {
    const cfgDir = makeTempDir("app-arch-cfg-");
    resetAgentRuntimeConfigCacheForTest(join(cfgDir, "settings.sqlite"));
    expect(getAgentRuntimeConfig().architectEditorEnabled).toBe(false);

    const repo = makeTempDir("app-arch-repo-");
    const defaultPrompt = await buildComposedAgentSystemPrompt({
      baseCwd: repo,
      mode: "agent",
      promptText: "Update parser",
    });
    expect(defaultPrompt).not.toContain("<architectEditorProtocol>");

    updateAgentRuntimeConfig({
      architectEditorEnabled: true,
      editorModelId: "openai/gpt-4o-mini",
    });
    expect(getAgentRuntimeConfig().architectEditorEnabled).toBe(true);
    expect(getAgentRuntimeConfig().editorModelId).toBe("openai/gpt-4o-mini");

    const enabledPrompt = await buildComposedAgentSystemPrompt({
      baseCwd: repo,
      mode: "agent",
      promptText: "Update parser",
    });
    expect(enabledPrompt).toContain("<architectEditorProtocol>");
    expect(enabledPrompt).toContain("openai/gpt-4o-mini");

    const models = [
      { provider: "anthropic", id: "claude-sonnet-4-6", reasoning: true, cost: { input: 3, output: 15 } },
      { provider: "openai", id: "gpt-4o-mini", reasoning: false, cost: { input: 0.15, output: 0.6 } },
    ];
    const fakeRuntime = {
      getModels: () => models,
      getAvailable: async () => models,
      getModel: (p: string, id: string) => models.find((m) => m.provider === p && m.id === id),
    } as unknown as ModelRuntime;

    const pair = await resolveArchitectEditorPair(fakeRuntime, models[0] as never);
    expect(pair.enabled).toBe(true);
    expect(pair.editorModel?.id).toBe("gpt-4o-mini");
  });

  it("resets per-thread stuck history when a fresh user prompt starts via processInput", async () => {
    const opened = await makeTempStorage();
    try {
      const storage = createBrainStorageFromDriver(opened.driver);
      const lane = new SignalLane(storage.signals);
      const processor = createStuckDetectorProcessor();
      const abortFn = vi.fn(() => {
        throw new Error("aborted_stuck");
      });

      // Turn 1 accumulates 2 identical error steps (just below 3-step threshold)
      for (let step = 0; step < 2; step++) {
        await processor.processOutputStep!({
          sessionId: "s-turn-reset",
          threadId: "t-turn-reset",
          cwd: "C:/repo",
          runId: `r-${step}`,
          retryCount: 0,
          stepIndex: step,
          assistantMessage: assistantTextMsg("", "enoent foo.ts"),
          toolResultCount: 0,
          signalLane: lane,
          abort: abortFn as never,
          state: {},
        });
      }

      // Fresh user prompt clears Turn 1 history
      await processor.processInput!({
        sessionId: "s-turn-reset",
        threadId: "t-turn-reset",
        cwd: "C:/repo",
        runId: "r-fresh",
        retryCount: 0,
        prompt: "Now inspect bar.ts",
        systemPrompt: "sys",
        messages: [],
        signalLane: lane,
        abort: abortFn as never,
        state: {},
      });

      // First identical error on Turn 2 must NOT false-positive abort as 3rd error
      await expect(
        processor.processOutputStep!({
          sessionId: "s-turn-reset",
          threadId: "t-turn-reset",
          cwd: "C:/repo",
          runId: "r-2",
          retryCount: 0,
          stepIndex: 0,
          assistantMessage: assistantTextMsg("", "enoent foo.ts"),
          toolResultCount: 0,
          signalLane: lane,
          abort: abortFn as never,
          state: {},
        }),
      ).resolves.toBeUndefined();
      expect(abortFn).not.toHaveBeenCalled();
    } finally {
      closeStorage(opened);
    }
  });

  it("never false-positives context_overflow_thrash on non-error file reads or assistant prose mentioning 413/context limit", async () => {
    const opened = await makeTempStorage();
    try {
      const bundle = createBrainStorageFromDriver(opened.driver);
      const lane = new SignalLane(bundle.signals);
      const processor = createStuckDetectorProcessor();
      const abortFn = vi.fn();

      await processor.processInput!({
        sessionId: "s-no-false-overflow",
        threadId: "t-no-false-overflow",
        cwd: "C:/repo",
        runId: "r-1",
        retryCount: 0,
        prompt: "Review SEO extension",
        systemPrompt: "sys",
        messages: [],
        signalLane: lane,
        abort: abortFn as never,
        state: {},
      });

      for (let i = 0; i < 3; i += 1) {
        await processor.processOutputStep!({
          sessionId: "s-no-false-overflow",
          threadId: "t-no-false-overflow",
          cwd: "C:/repo",
          runId: "r-1",
          retryCount: 0,
          stepIndex: i,
          assistantMessage: assistantTextMsg("Checked HTTP 413 and context limit handling in popup.js."),
          toolResultCount: 1,
          signalLane: lane,
          abort: abortFn as never,
          state: {},
        });
        await processor.processInputStep!({
          sessionId: "s-no-false-overflow",
          threadId: "t-no-false-overflow",
          cwd: "C:/repo",
          runId: "r-1",
          retryCount: 0,
          stepIndex: i + 1,
          signalLane: lane,
          abort: abortFn as never,
          state: {},
          messages: Array.from({ length: i + 1 }, () => ({
            role: "toolResult",
            isError: false,
            content: [{ type: "text", text: "status === 413 || context limit reached in mock response" }],
          })) as unknown as AgentMessage[],
        });
      }

      expect(abortFn).not.toHaveBeenCalled();
    } finally {
      closeStorage(opened);
    }
  });
});

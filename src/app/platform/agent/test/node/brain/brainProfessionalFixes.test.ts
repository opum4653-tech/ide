/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it, vi } from "vitest";
import { classifyTurnIntent } from "@app/agent";
import { assessPromptClarityAndImpact } from "../../../node/brain/processors/clarifierGate";
import { createToolOutputBudgetProcessor } from "../../../node/brain/processors/outputBudget";
import { CriticGateEvaluator } from "../../../node/brain/evals/criticGate";
import { createFinishRecoveryProcessor } from "../../../node/brain/processors/finishRecovery";
import { WorkingMemoryManager } from "../../../node/brain/memory/workingMemory";
import { assessTaskComplexity } from "../../../node/brain/routing/complexityRouter";
import { MultiPerspectiveReviewer } from "../../../node/brain/evals/multiPerspective";
import { createStuckDetectorProcessor } from "../../../node/brain/processors/stuckDetector";
import { ProcessorRunner } from "../../../node/brain/processors/processorRunner";
import { isFailoverEligibleError } from "../../../node/endpoint/modelAdapter";

describe("professional brain fixes", () => {
  it("classifies Bengali questions as read-only and Bengali write requests as implement", () => {
    expect(classifyTurnIntent("কীভাবে এই ফাইলটা কাজ করে", "agent")).toBe("readonly");
    expect(classifyTurnIntent("এই ফাইলটা ঠিক করো", "agent")).toBe("implement");
    expect(classifyTurnIntent("হ্যালো", "agent")).toBe("casual");
  });

  it("asks for clarification on vague Bengali write requests but not on anchored ones", () => {
    expect(assessPromptClarityAndImpact("ড্যাশবোর্ড বানাও").needsClarification).toBe(true);
    expect(
      assessPromptClarityAndImpact("src/app/workbench/App.tsx ফাইলে বাগ ঠিক করো")
        .needsClarification,
    ).toBe(false);
  });

  it("registers a tool-output budget processor that bounds large tool results", () => {
    const processor = createToolOutputBudgetProcessor({ perToolCap: 1_000, turnBudget: 1_000 });
    expect(processor.id).toBe("brain-tool-output-budget");
    const result = processor.processInputStep?.({
      sessionId: "s1",
      threadId: "s1",
      cwd: process.cwd(),
      runId: "r1",
      retryCount: 0,
      stepIndex: 0,
      state: {},
      abort: () => {
        throw new Error("unexpected abort");
      },
      messages: [
        {
          role: "toolResult",
          toolCallId: "c1",
          toolName: "read",
          content: [{ type: "text", text: "A".repeat(20_000) }],
          timestamp: 1,
        } as never,
      ],
    });
    const messages = (result as { messages: Array<{ content: Array<{ text: string }> }> }).messages;
    expect(messages[0].content[0].text.length).toBeLessThan(2_000);
  });

  it("runs the model critic on the coordinator role instead of the fast role", async () => {
    const seen: Array<{ role?: string }> = [];
    const critic = new CriticGateEvaluator(undefined, async (request) => {
      seen.push({ role: request.role });
      return '{"score":0.9,"critique":"ok","missingChecks":[]}';
    });
    await critic.evaluate({
      sessionId: "s1",
      threadId: "s1",
      runId: "r1",
      cwd: process.cwd(),
      objective: "verify the change",
      lastUserMessage: "verify the change",
      lastAssistantText: "Verified the change with tests.",
      messages: [],
      enableModelCritique: true,
    });
    expect(seen).toHaveLength(1);
    expect(seen[0].role).toBe("coordinator");
  });

  it("signals the model once length retries are exhausted instead of silently continuing", async () => {
    const processor = createFinishRecoveryProcessor();
    const signals: Array<{ tagName?: string }> = [];
    const base = {
      threadId: "t1",
      sessionId: "t1",
      cwd: process.cwd(),
      runId: "r1",
      retryCount: 0,
      state: {},
      assistantMessage: { stopReason: "length" } as never,
      toolResultCount: 0,
      stepIndex: 0,
      abort: () => {
        throw new Error("retry");
      },
      sendSignal: async (input: { tagName?: string }) => {
        signals.push(input);
      },
    };
    for (let i = 0; i < 2; i++) {
      await expect(processor.processOutputStep?.(base)).rejects.toThrow("retry");
    }
    await processor.processOutputStep?.(base);
    expect(signals).toHaveLength(1);
    expect(signals[0].tagName).toBe("truncatedAnswerNotice");
  });

  it("does not store the same durable working-memory note twice", async () => {
    let entry: { value: unknown; revision: number } | undefined;
    const store = {
      getState: () => entry,
      setState: (_threadId: string, _slot: string, value: unknown, revision: number) => {
        entry = { value, revision: revision + 1 };
        return entry;
      },
    } as never;
    const memory = new WorkingMemoryManager(store);
    await memory.update("t1", { appendNote: "Routes use the settings nav." });
    await memory.update("t1", { appendNote: "routes use the settings nav" });
    const saved = memory.get("t1");
    expect(saved.notes).toHaveLength(1);
  });

  it("keeps the critic call non-fatal when the model response is invalid", async () => {
    const critic = new CriticGateEvaluator(undefined, vi.fn().mockResolvedValue("not json"));
    const verdict = await critic.evaluate({
      sessionId: "s2",
      threadId: "s2",
      runId: "r2",
      cwd: process.cwd(),
      objective: "verify",
      lastAssistantText: "Done.",
      messages: [],
      enableModelCritique: true,
    });
    expect(verdict.evaluated).toBe(true);
  });

  it("routes a short question to the cheap tier and a broad multi-file task to the reasoning tier", () => {
    const small = assessTaskComplexity("what does this function do?");
    expect(small.tier).toBe("simple");
    expect(small.strategy).toBe("speed");
    expect(small.effort).toBe("minimal");

    const greeting = assessTaskComplexity("হ্যালো");
    expect(greeting.tier).toBe("simple");

    const big = assessTaskComplexity(
      "Refactor auth across src/app/a.ts, src/app/b.ts, src/app/c.ts, src/app/d.ts, src/app/e.ts. " +
        "Fix the TypeError: undefined is not a function stack trace. Steps:\n- move the guard\n- add tests\n- update callers\n- run typecheck\n```ts\nconst a = 1;\n```\n" +
        "x".repeat(900),
    );
    expect(big.tier).toBe("complex");
    expect(big.strategy).toBe("quality");
    expect(big.effort).toBe("medium");

    const medium = assessTaskComplexity(
      "Update the settings page so the theme list reloads after a save in src/app/theme.ts, and make sure the preview panel in src/app/preview.tsx still shows the selected theme after the settings panel closes and reopens, without breaking the keyboard shortcut that opens the shortcuts tab.",
    );
    expect(medium.tier).toBe("standard");
    expect(medium.strategy).toBe("balanced");
  });

  it("fails over on provider errors but never on billing, privacy or abort errors", () => {
    expect(isFailoverEligibleError(new Error("503 Service Unavailable"))).toBe(true);
    expect(isFailoverEligibleError(new Error("read ECONNRESET"))).toBe(true);
    expect(isFailoverEligibleError(new Error("429 rate limit exceeded"))).toBe(true);
    expect(isFailoverEligibleError(new Error("Insufficient credits"))).toBe(false);
    expect(isFailoverEligibleError(new Error("Local-Only Privacy Lock active"))).toBe(false);
    expect(isFailoverEligibleError(new Error("Request aborted"))).toBe(false);
    expect(isFailoverEligibleError(new Error("invalid api key"))).toBe(false);
  });

  it("asks the oracle for a second opinion from a different configured model", async () => {
    const seen: Array<{ preferDistinctModel?: boolean; role?: string }> = [];
    const reviewer = new MultiPerspectiveReviewer(async (request) => {
      seen.push({ preferDistinctModel: request.preferDistinctModel, role: request.role });
      return "PASS: fine";
    });
    await reviewer.consultOracle("Is the retry bound safe?");
    expect(seen).toHaveLength(1);
    expect(seen[0]?.preferDistinctModel).toBe(true);
  });

  it("skips a crashing processor instead of failing the whole turn", async () => {
    const runner = new ProcessorRunner([
      {
        id: "boom",
        name: "Crashing processor",
        async processInput() {
          throw new Error("boom");
        },
      },
      {
        id: "after",
        name: "Healthy processor",
        async processInput() {
          return { systemPrompt: "prompt-after-crash" };
        },
      },
    ]);
    const outcome = await runner.runProcessInput(
      { sessionId: "s1", threadId: "s1", cwd: process.cwd(), runId: "r1", retryCount: 0, state: {} },
      { systemPrompt: "start", prompt: "hi", messages: [] },
    );
    expect(outcome.aborted).toBe(false);
    if (!outcome.aborted) expect(outcome.value.systemPrompt).toBe("prompt-after-crash");
  });

  it("tells the host about a stuck loop so the user sees a notice", async () => {
    const notices: Array<{ mode: string; retrying: boolean }> = [];
    const processor = createStuckDetectorProcessor({
      onStuck: (event) => notices.push({ mode: event.mode, retrying: event.retrying }),
    });
    const assistant = (text: string) => ({ role: "assistant", content: [{ type: "text", text }] }) as never;
    const base = {
      sessionId: "s1",
      threadId: "t1",
      cwd: process.cwd(),
      runId: "r1",
      retryCount: 0,
      state: {},
      abort: (() => undefined) as never,
      toolResultCount: 0,
    };
    for (let i = 0; i < 4; i++) {
      await processor.processOutputStep?.({ ...base, stepIndex: i, assistantMessage: assistant("I will now write the fix.") });
    }
    expect(notices).toHaveLength(1);
    expect(notices[0]?.mode).toBe("monologue_loop");
    expect(notices[0]?.retrying).toBe(true);
  });
});

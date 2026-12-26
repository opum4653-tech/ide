/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { closeStorage, openStorage } from "@app/storage";
import { createBrainStorageFromDriver } from "../../../node/brain/runtimeStore";
import { BrainAgentController } from "../../../node/brain/controller/agentController";
import { TurnTelemetryTracker } from "../../../node/brain/observability/turnTelemetry";
import { buildSplitAgentPromptParts, registerPromptBuilder } from "../../../../../code/electronMain/host/context/promptBuilder";
import { coreToolsForMode } from "../../../node/tools/router/catalog";
import { recordFileExplored, resetWorkingMemory } from "../../../../../code/electronMain/host/context/sessionTracker";

const tempDirs: string[] = [];

afterEach(() => {
  resetWorkingMemory();
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Turn telemetry and baseline token-efficiency measurement", () => {
  it("tracks multi-turn TTFT, thinkingMs, generationMs, toolWaitMs, cacheHitRatio, and token totals accurately", () => {
    const tracker = new TurnTelemetryTracker();
    tracker.recordEvent("s-1", { type: "agent_start" }, 1000);
    tracker.recordEvent("s-1", { type: "turn_start" }, 1010);
    tracker.recordEvent("s-1", { type: "message_update", assistantMessageEvent: { type: "thinking_start" } }, 1250);
    tracker.recordEvent("s-1", { type: "message_update", assistantMessageEvent: { type: "thinking_delta", delta: "abc" } }, 1260);
    tracker.recordEvent("s-1", { type: "message_update", assistantMessageEvent: { type: "thinking_end" } }, 2250);
    tracker.recordEvent("s-1", { type: "tool_execution_start", toolCallId: "tc-1" }, 2260);
    tracker.recordEvent("s-1", { type: "tool_execution_end", toolCallId: "tc-1", isError: false }, 2460);
    tracker.recordEvent("s-1", {
      type: "message_update",
      assistantMessageEvent: {
        type: "done",
        message: { usage: { promptTokens: 200, cacheRead: 1800, completionTokens: 120, thinkingTokens: 60, totalTokens: 2120 } },
      },
    }, 2470);
    tracker.recordEvent("s-1", { type: "turn_start" }, 2500);
    tracker.recordEvent("s-1", { type: "message_update", assistantMessageEvent: { type: "text_delta", delta: "done" } }, 2600);
    tracker.recordEvent("s-1", { type: "message_update", assistantMessageEvent: { type: "text_end" } }, 2700);
    tracker.recordEvent("s-1", {
      type: "message_end",
      message: {
        role: "assistant",
        stopReason: "stop",
        usage: { promptTokens: 100, cacheRead: 2000, completionTokens: 80, totalTokens: 2180 },
      },
    }, 2710);
    const snap = tracker.recordEvent("s-1", { type: "agent_settled", stopReason: "stop" }, 2720)!;

    expect(snap.ttftMs).toBe(250);
    expect(snap.thinkingMs).toBe(1000);
    expect(snap.generationMs).toBe(100);
    expect(snap.toolWaitMs).toBe(200);
    expect(snap.llmTurns).toBe(2);
    expect(snap.toolCalls).toBe(1);
    expect(snap.failedToolCalls).toBe(0);
    expect(snap.uncachedInputTokens).toBe(300);
    expect(snap.cachedTokens).toBe(3800);
    expect(snap.outputTokens).toBe(200);
    expect(snap.thinkingTokens).toBe(60);
    expect(snap.cacheHitRatio).toBeCloseTo(3800 / 4100, 3);
    expect(snap.totalDurationMs).toBe(1720);
  });

  it("records current hot-path hook density, prompt cache stability, and schema breadth benchmark", async () => {
    const dir = mkdtempSync(join(tmpdir(), "agent-eff-"));
    tempDirs.push(dir);
    const opened = await openStorage({ filePath: join(dir, "brain.sqlite"), appVersion: "bench" });
    const bundle = createBrainStorageFromDriver(opened.driver, true);
    const controller = new BrainAgentController({
      storage: bundle,
      buildPrompt: async (args) => buildSplitAgentPromptParts({ ...args, mode: "agent" }),
    });

    const hookCounts: Record<string, number> = {};
    const handlers: Record<string, Array<(ev: unknown, ctx: unknown) => Promise<unknown> | unknown>> = {};
    const fakePi = {
      on(name: string, fn: (ev: unknown, ctx: unknown) => Promise<unknown> | unknown) {
        hookCounts[name] = (hookCounts[name] ?? 0) + 1;
        (handlers[name] ??= []).push(fn);
      },
      registerTool() {},
      registerCommand() {},
    } as unknown as ExtensionAPI;

    controller.registerExtension(fakePi, dir);

    recordFileExplored(dir, join(dir, "src/index.ts"));
    const split1 = await buildSplitAgentPromptParts({ baseCwd: dir, promptText: "hi", mode: "agent" });
    const split2 = await buildSplitAgentPromptParts({ baseCwd: dir, promptText: "explain flow", mode: "ask" });

    let syntheticUserInjected = 0;
    for (const h of handlers["before_agent_start"] ?? []) {
      await h({ systemPrompt: "base", prompt: "review this repo architecture" }, { cwd: dir, sessionManager: { getSessionId: () => "bench-1" } });
    }
    const ctxHandlers = handlers["context"] ?? [];
    for (const h of ctxHandlers) {
      const res = (await h({ messages: [{ role: "user", content: "review repo", timestamp: 1 }] }, { cwd: dir, sessionManager: { getSessionId: () => "bench-1" } })) as { messages?: unknown[] } | undefined;
      if (res?.messages && res.messages.length > 1) syntheticUserInjected += res.messages.length - 1;
    }

    const { buildPortableBrainSections } = await import("@app/agent");
    const portablePrompt = buildPortableBrainSections({ mode: "agent", cwd: dir }).join("\n");

    const { classifyTurnIntent, pruneToolsForTurnIntent } = await import("../../../common/routerIntent");
    const casualPruned = pruneToolsForTurnIntent(coreToolsForMode("agent"), "agent", classifyTurnIntent("hi", "agent"));
    const reviewPruned = pruneToolsForTurnIntent(coreToolsForMode("agent"), "agent", classifyTurnIntent("review this extension project", "agent"));

    const metricSummary = {
      beforeAgentStartListeners: hookCounts["before_agent_start"] ?? 0,
      contextListeners: hookCounts["context"] ?? 0,
      toolExecEndListeners: hookCounts["tool_execution_end"] ?? 0,
      agentCoreToolCount: coreToolsForMode("agent").length,
      casualPrunedToolCount: casualPruned.length,
      reviewPrunedToolCount: reviewPruned.length,
      askCoreToolCount: coreToolsForMode("ask").length,
      systemPromptChars: split1.systemPrompt.length,
      askSystemPromptChars: split2.systemPrompt.length,
      turnContextChars: split1.turnContext.length,
      hasAvoidRereadHint: split1.turnContext.includes("avoid re-reading unchanged files"),
      hasHardcodedUiRulesInPortableCore: portablePrompt.includes("docs/uiRules.md"),
      ninideAddonHasUiRules: split1.systemPrompt.includes("docs/uiRules.md"),
      syntheticUserMessagesInjectedPerStep: syntheticUserInjected,
    };
    console.log("[efficiency-benchmark]", JSON.stringify(metricSummary));

    expect(metricSummary.beforeAgentStartListeners).toBe(1);
    expect(metricSummary.contextListeners).toBe(1);
    expect(metricSummary.toolExecEndListeners).toBe(1);
    expect(metricSummary.syntheticUserMessagesInjectedPerStep).toBe(0);
    expect(metricSummary.hasAvoidRereadHint).toBe(false);
    expect(metricSummary.hasHardcodedUiRulesInPortableCore).toBe(false);
    expect(metricSummary.casualPrunedToolCount).toBeLessThanOrEqual(4);
    expect(metricSummary.reviewPrunedToolCount).toBeLessThan(metricSummary.agentCoreToolCount);
    expect(metricSummary.systemPromptChars).toBeGreaterThan(0);
    controller.dispose();
    await closeStorage(opened);
  });
});

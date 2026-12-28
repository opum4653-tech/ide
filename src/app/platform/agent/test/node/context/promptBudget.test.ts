/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { budgetPromptSections } from "../../../node/context/promptBudget";
import { sanitizeCrossProviderThinking } from "../../../node/context/thinkingState";
import { createDanglingToolRepairProcessor } from "../../../node/brain/processors/danglingToolRepair";

describe("Phase 2 — Priority Prompt Budget & Cross-Provider Replay Repair", () => {
  it("preserves required sections and positional KV ordering while dropping low-priority overflow sections", () => {
    const res = budgetPromptSections(
      [
        { id: "identity", content: "You are Ninsor.", priority: 100, required: true },
        { id: "optional-low", content: "LOW ".repeat(200), priority: 20 },
        { id: "optional-high", content: "Important high-priority workspace context.", priority: 85 },
      ],
      140,
    );

    expect(res.keptIds).toEqual(["identity", "optional-high"]);
    expect(res.droppedIds).toEqual(["optional-low"]);
    expect(res.totalTokens).toBeLessThanOrEqual(140);
  });

  it("strips foreign signed thinking blocks when failing over to another provider family", () => {
    const history = [
      {
        role: "assistant",
        provider: "anthropic",
        content: [
          { type: "thinking", thinking: "internal chain", thinkingSignature: "sig-xyz" },
          { type: "text", text: "Checked file." },
        ],
      },
    ];

    const sameProvider = sanitizeCrossProviderThinking(history, "anthropic/claude-sonnet-4");
    expect(sameProvider.sanitizedCount).toBe(0);
    expect(sameProvider.messages[0].content).toHaveLength(2);

    const switchedProvider = sanitizeCrossProviderThinking(history, "openai/gpt-5");
    expect(switchedProvider.sanitizedCount).toBe(1);
    expect(switchedProvider.messages[0].content).toEqual([{ type: "text", text: "Checked file." }]);
  });

  it("heals stringified malformed JSON tool arguments and foreign thinking blocks in processor", async () => {
    const processor = createDanglingToolRepairProcessor();
    const out = await processor.processInputStep?.({
      sessionId: "s1",
      threadId: "s1",
      cwd: process.cwd(),
      runId: "r1",
      retryCount: 0,
      stepIndex: 0,
      state: { activeProviderId: "openai" },
      abort: () => {
        throw new Error("unexpected");
      },
      messages: [
        {
          role: "assistant",
          provider: "anthropic",
          content: [
            { type: "thinking", thinkingSignature: "opaque-anthropic" },
            { type: "toolCall", id: "tc-1", name: "read", arguments: "{path: 'a.ts',}" },
          ],
          timestamp: 1,
        } as never,
        {
          role: "toolResult",
          toolCallId: "tc-1",
          toolName: "read",
          content: [{ type: "text", text: "ok" }],
          timestamp: 2,
        } as never,
      ],
    });

    const patched = (out as unknown as { messages: Array<{ content: Array<Record<string, unknown>> }> }).messages;
    expect(patched[0].content).toHaveLength(1);
    expect(patched[0].content[0].arguments).toEqual({ path: "a.ts" });
  });
});

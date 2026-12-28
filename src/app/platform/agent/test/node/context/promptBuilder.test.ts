/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import {
  buildComposedAgentSystemPrompt,
  buildIdeIdentityPrompt,
  registerPromptBuilder,
} from "../../../node/context/promptBuilder";

describe("promptBuilder", () => {
  it("composes cache-stable systemPrefix and tail turnContext message via before_agent_start", async () => {
    let handler:
      | ((event: unknown, ctx: unknown) => Promise<{ systemPrompt: string; message?: { customType: string; content: string; display: boolean } }>)
      | null = null;
    const fakePi = {
      on(
        eventName: string,
        fn: (event: unknown, ctx: unknown) => Promise<{ systemPrompt: string; message?: { customType: string; content: string; display: boolean } }>,
      ) {
        if (eventName === "before_agent_start") handler = fn;
      },
    };
    registerPromptBuilder(fakePi as never, "/workspace/demo");
    expect(handler).not.toBeNull();

    const result = await handler!({ systemPrompt: "base-prompt", prompt: "/review" }, {});
    expect(result.systemPrompt).toContain("base-prompt");
    expect(result.systemPrompt).toContain("<agentIdentity>");
    expect(result.systemPrompt).toContain("<workflowProtocol>");
    expect(result.systemPrompt).toContain("<toolDiscipline>");
    expect(result.systemPrompt).toContain("<modelFamilyGuidance");
    expect(result.systemPrompt).toContain("Never run speculative builds on conversational queries");
    expect(result.systemPrompt).toContain("<expressionAndCapabilities>");
    expect(result.systemPrompt).toContain("<environment>");
    expect(result.systemPrompt).not.toContain('<intentGuidance kind="review">');
    expect(result.message?.customType).toBe("app-turn-context");
    expect(result.message?.display).toBe(false);
    expect(result.message?.content).toContain('<intentGuidance kind="review">');

    const secondTurn = await handler!({ systemPrompt: "base-prompt", prompt: "follow up" }, {});
    expect(secondTurn.systemPrompt).toBe(result.systemPrompt);
  });

  it("falls back to buildIdeIdentityPrompt when baseSystemPrompt is empty", async () => {
    const prompt = await buildComposedAgentSystemPrompt({
      baseSystemPrompt: "",
      baseCwd: "/workspace/demo",
      mode: "ask",
    });
    expect(prompt.startsWith(buildIdeIdentityPrompt("/workspace/demo"))).toBe(true);
    expect(prompt).toContain('<workflowProtocol mode="ask">');
    expect(prompt).toContain("match your tool usage strictly to the user's actual request");
  });
});

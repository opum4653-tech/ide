/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import {
  buildComposedAgentSystemPrompt,
  buildIdeIdentityPrompt,
  registerPromptBuilder,
} from "../promptBuilder";

describe("promptBuilder", () => {
  it("composes App brain sections, environment block, and intent guidance via before_agent_start", async () => {
    let handler: ((event: unknown, ctx: unknown) => Promise<{ systemPrompt: string }>) | null = null;
    const fakePi = {
      on(eventName: string, fn: (event: unknown, ctx: unknown) => Promise<{ systemPrompt: string }>) {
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
    expect(result.systemPrompt).toContain("<expressionAndCapabilities>");
    expect(result.systemPrompt).toContain("<environment>");
    expect(result.systemPrompt).toContain('<intentGuidance kind="review">');
  });

  it("falls back to buildIdeIdentityPrompt when baseSystemPrompt is empty", async () => {
    const prompt = await buildComposedAgentSystemPrompt({
      baseSystemPrompt: "",
      baseCwd: "/workspace/demo",
      mode: "ask",
    });
    expect(prompt.startsWith(buildIdeIdentityPrompt("/workspace/demo"))).toBe(true);
    expect(prompt).toContain('<workflowProtocol mode="ask">');
  });
});

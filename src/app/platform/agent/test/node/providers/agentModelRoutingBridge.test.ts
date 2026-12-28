/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { routeAutoModelLocal } from "../../../node/providers/agentModelRoutingBridge";

describe("routeAutoModelLocal (Phase B)", () => {
  const candidates = [
    {
      providerId: "openai",
      modelId: "gpt-4.1-mini",
      contextWindow: 128000,
      reasoning: false,
      input: ["text"] as const,
      cost: { input: 0.4, output: 1.6 },
    },
    {
      providerId: "anthropic",
      modelId: "claude-sonnet-4",
      contextWindow: 200000,
      reasoning: true,
      input: ["text", "image"] as const,
      cost: { input: 3, output: 15 },
    },
  ];

  it("routes simple queries to fast low-cost tier", () => {
    const res = routeAutoModelLocal({
      prompt: "Say hello",
      contextTokens: 200,
      requiresImages: false,
      candidates: candidates as never,
    });
    expect(res.modelId).toBe("gpt-4.1-mini");
  });

  it("keeps an error-driven multi-file request on the reasoning tier", () => {
    const res = routeAutoModelLocal({
      prompt:
        "Fix the TypeError stack trace in src/app/auth.ts and src/app/login.ts. Steps:\n- read the guard\n- patch the caller\n- rerun the check",
      contextTokens: 500,
      requiresImages: false,
      candidates: candidates as never,
    });
    expect(res.reason).toBe("complex-reasoning-tier");
    expect(res.modelId).toBe("claude-sonnet-4");
  });

  it("routes architectural/debugging or image prompts to reasoning/vision tier", () => {
    const res = routeAutoModelLocal({
      prompt: "Refactor the async deadlock and race condition in multi-file kernel bridge",
      contextTokens: 2000,
      requiresImages: true,
      candidates: candidates as never,
    });
    expect(res.modelId).toBe("claude-sonnet-4");
  });
});

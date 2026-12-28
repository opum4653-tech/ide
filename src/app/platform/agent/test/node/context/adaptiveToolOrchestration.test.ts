/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { buildAgentBrainSections, detectModelFamily } from "../../../node/context/modelPrompts";

describe("Adaptive Tool Orchestration Prompts", () => {
  const families = [
    { modelId: "claude-sonnet-4", providerId: "anthropic", expected: "anthropic" },
    { modelId: "gpt-5", providerId: "openai", expected: "openai" },
    { modelId: "gemini-2.5-pro", providerId: "google", expected: "gemini" },
    { modelId: "deepseek/deepseek-v4.1-flash:free", providerId: "sandbase", expected: "deepseek" },
    { modelId: "custom-local", providerId: "ollama", expected: "default" },
  ] as const;

  it("removes fixed batch-size and single-wave dogma across all model families and modes", () => {
    for (const fam of families) {
      expect(detectModelFamily(fam.modelId, fam.providerId)).toBe(fam.expected);
      for (const mode of ["agent", "plan", "debug", "ask"] as const) {
        const text = buildAgentBrainSections({
          mode,
          modelId: fam.modelId,
          providerId: fam.providerId,
          cwd: process.cwd(),
        }).join("\n");

        expect(text).not.toMatch(/whether 2 or 20\+/i);
        expect(text).not.toMatch(/together in ONE turn/i);
        expect(text).not.toMatch(/in a SINGLE parallel turn/i);
        expect(text).not.toMatch(/simultaneously in one wave/i);
        expect(text).toMatch(/concurrently|parallel/i);
        expect(text).toMatch(/sequential/i);
      }
    }
  });
});

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { buildDynamicHomeSuggestions } from "../homeSuggestions";

describe("Home Dynamic Brain Context Suggestions & Chat/Task Modes", () => {
  it("synthesizes workspace-grounded suggestions referencing live repoMap files and adapts by mode", () => {
    const chatSuggestions = buildDynamicHomeSuggestions({
      cwd: "C:\\work\\alpha-app",
      repoFiles: ["src/router.ts", "src/authService.ts"],
      scores: [],
      interactionMode: "chat",
    });

    expect(chatSuggestions.length).toBe(4);
    expect(chatSuggestions[0]?.label).toContain("src/router.ts");
    expect(chatSuggestions[0]?.label).toContain("src/authService.ts");
    expect(chatSuggestions.every((s) => s.mode === "chat")).toBe(true);

    const taskSuggestions = buildDynamicHomeSuggestions({
      cwd: "C:\\work\\alpha-app",
      repoFiles: ["src/router.ts", "src/authService.ts"],
      scores: [{ scorerId: "critic-gate", score: 0.3, summary: "Missing regression test in authService" }],
      interactionMode: "task",
    });

    expect(taskSuggestions.length).toBe(4);
    expect(taskSuggestions.every((s) => s.mode === "task")).toBe(true);
    expect(taskSuggestions.some((s) => s.prompt.includes("Missing regression test"))).toBe(true);
    expect(taskSuggestions.some((s) => s.label.includes("src/router.ts"))).toBe(true);
  });
});

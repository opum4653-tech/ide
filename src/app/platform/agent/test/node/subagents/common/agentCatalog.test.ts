/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import {
  BUILTIN_SUBAGENTS,
  buildSubagentGoal,
  getSubagentPreset,
  parseAgentMarkdown,
} from "../../../../node/subagents/common/agentCatalog";

describe("subagent catalog", () => {
  it("has many unique agents with roles and prompts", () => {
    expect(BUILTIN_SUBAGENTS.length).toBeGreaterThanOrEqual(12);
    const ids = BUILTIN_SUBAGENTS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const preset of BUILTIN_SUBAGENTS) {
      expect(preset.systemPrompt.length).toBeGreaterThan(20);
      expect(preset.role).toBe(preset.id);
      expect(preset.title.length).toBeGreaterThan(0);
    }
  });

  it("marks only read-only roles as read-only", () => {
    expect(getSubagentPreset("explorer")?.readOnly).toBe(true);
    expect(getSubagentPreset("reviewer")?.readOnly).toBe(true);
    expect(getSubagentPreset("implementer")?.readOnly).toBe(false);
    expect(getSubagentPreset("tester")?.readOnly).toBe(false);
  });

  it("builds a goal with role rules, tools and the task", () => {
    const preset = getSubagentPreset("reviewer")!;
    const goal = buildSubagentGoal(preset, "  check the auth diff  ");
    expect(goal).toContain(preset.systemPrompt);
    expect(goal).toContain("Preferred tools:");
    expect(goal).toContain("Task:\ncheck the auth diff");
    expect(goal).toContain("RESULT:");
  });

  it("parses user agent markdown with frontmatter", () => {
    const parsed = parseAgentMarkdown(
      ["---", "name: api-auditor", "description: Checks REST calls", "tools: read, grep", "---", "You audit REST calls."].join("\n"),
    );
    expect(parsed.name).toBe("api-auditor");
    expect(parsed.description).toBe("Checks REST calls");
    expect(parsed.tools).toEqual(["read", "grep"]);
    expect(parsed.body).toBe("You audit REST calls.");
  });

  it("parses a file without frontmatter as plain instructions", () => {
    const parsed = parseAgentMarkdown("Just do the task.");
    expect(parsed.body).toBe("Just do the task.");
    expect(parsed.name).toBeUndefined();
  });
});

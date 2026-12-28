/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { product } from "@app/product";
import {
  BUILTIN_SUBAGENTS,
  buildSubagentGoal,
  getSubagentPreset,
  listSubagentPresets,
  parseAgentMarkdown,
} from "../../../../node/subagents/common/agentCatalog";
import { buildSubagentFirewallDigest } from "../../../../node/subagents/common/contextFirewall";
import { DelegationLedger } from "../../../../node/brain/controller/delegationLedger";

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

  it("loads project-level .ninide/agents/*.md presets, bounds firewall digests, and enforces delegation depth", async () => {
    const root = mkdtempSync(join(os.tmpdir(), "ninide-agent-md-"));
    try {
      const agentsDir = join(root, product.dataFolderName, "agents");
      mkdirSync(agentsDir, { recursive: true });
      writeFileSync(
        join(agentsDir, "desktopHelper.md"),
        ["---", "name: desktopHelper", "description: Assists with desktop validation", "tools: read", "---", "Verify UI changes cleanly."].join("\n"),
        "utf8",
      );
      const list = await listSubagentPresets(root);
      expect(list.some((p) => p.id === "desktophelper")).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }

    const digest = buildSubagentFirewallDigest({
      taskId: "t1",
      role: "explorer",
      status: "completed",
      outcome: `Token sk-proj-${"A1b2C3d4".repeat(4)} found`,
    });
    expect(digest.outcome).not.toContain("sk-proj-");

    const ledger = new DelegationLedger({ maxDepth: 2 });
    expect(ledger.canDelegateAtDepth(2).allowed).toBe(true);
    expect(ledger.canDelegateAtDepth(3).allowed).toBe(false);
  });

  it("loads official VS Code .github/agents/*.agent.md files and honors model-invocation flags", async () => {
    const root = mkdtempSync(join(os.tmpdir(), "ninide-vscode-agents-"));
    try {
      const agentsDir = join(root, ".github", "agents");
      mkdirSync(agentsDir, { recursive: true });
      writeFileSync(
        join(agentsDir, "reviewer-bot.agent.md"),
        [
          "---",
          "name: reviewer-bot",
          "description: Reviews diffs without editing files",
          "tools: ['read', 'search']",
          "model: ['gpt-4.1', 'o4-mini']",
          "---",
          "Review the change and report defects.",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(agentsDir, "editor.agent.md"),
        ["---", "name: editor", "description: Edits code", "tools: ['edit']", "---", "Make scoped edits."].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(agentsDir, "hidden.agent.md"),
        ["---", "name: hidden", "disable-model-invocation: true", "---", "Hidden from delegation."].join("\n"),
        "utf8",
      );

      const list = await listSubagentPresets(root);
      const reviewer = list.find((p) => p.id === "reviewer-bot");
      expect(reviewer).toBeDefined();
      expect(reviewer?.source).toBe("project");
      expect(reviewer?.tools).toEqual(["read", "search"]);
      expect(reviewer?.model).toBe("gpt-4.1");
      expect(reviewer?.readOnly).toBe(true);
      expect(list.find((p) => p.id === "editor")?.readOnly).toBe(false);
      expect(list.some((p) => p.id === "hidden")).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("falls back to plain instructions when YAML frontmatter is invalid", () => {
    const parsed = parseAgentMarkdown("---\nname: [broken\n---\nFollow these steps.");
    expect(parsed.body).toBe("Follow these steps.");
  });
});

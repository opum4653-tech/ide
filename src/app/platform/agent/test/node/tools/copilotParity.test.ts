/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  calibratedThinkingBudgetTokens,
  inferModelCompatHints,
  inferModelReasoningCapability,
  normalizeRuntimeModelReasoning,
  type ModelLikeForReasoning,
} from "../../../../../code/electronMain/host/context/modelReasoning";
import { buildComposedAgentSystemPrompt } from "../../../../../code/electronMain/host/context/promptBuilder";
import { recommendedReasoningDirective } from "../../../../../code/electronMain/host/context/thinkingState";
import { executeScopedMemoryCommand } from "../../../../../code/electronMain/memory/scopedMemory";
import { applyHealedReplace, unescapeOverEscapedString } from "../../../common/tools/fs/write/editHealing";
import { getLearnedPreferredEditTool, recordModelEditOutcome, resetModelEditLearning } from "../../../common/tools/fs/write/editLearning";
import { cellSourceText, resolveCellId } from "../../../node/tools/notebook/inspect";
import { scoreToolRelevance } from "../../../node/tools/router/toolSearch";
import { discoverWorkspaceTasks } from "../../../node/tools/toolchain/tasks/tasks";
import { registerGuardedTool } from "../../../node/tools/common/toolSafety";
import { normalizeQuestionResult } from "../../../node/tools/workflow/tasks/flow";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  resetModelEditLearning();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("Copilot Parity — Phase 0 Thinking, Compat & System Prompt", () => {
  it("auto-infers reasoning capability & proxy compat for custom gateways", () => {
    expect(inferModelReasoningCapability("deepseek/deepseek-v4.1-flash", "custom", "openai-completions", false, false)).toBe(true);
    expect(inferModelReasoningCapability("claude-sonnet-4", "custom", "anthropic-messages", false, false)).toBe(true);
    expect(inferModelReasoningCapability("gpt-4o-mini", "openai", "openai-responses", false, false)).toBe(false);
    expect(inferModelReasoningCapability("deepseek-r1", "custom", "openai-completions", false, true)).toBe(false);

    const compat = inferModelCompatHints("deepseek/deepseek-v4.1-flash", "sandbase", "https://api.sandbase.ai/v1");
    expect(compat?.supportsReasoningEffort).toBe(true);
    expect(compat?.requiresReasoningContentOnAssistantMessages).toBe(true);

    const model: ModelLikeForReasoning = {
      id: "deepseek/deepseek-v4.1-flash",
      provider: "sandbase",
      api: "openai-completions",
      baseUrl: "https://api.sandbase.ai/v1",
      reasoning: false,
    };
    expect(normalizeRuntimeModelReasoning(model)).toBe(true);
    expect(model.reasoning).toBe(true);
    expect(model.compat?.supportsReasoningEffort).toBe(true);
  });

  it("calibrates thinking budget headroom and level directives", () => {
    expect(calibratedThinkingBudgetTokens("off", 16384)).toBe(0);
    expect(calibratedThinkingBudgetTokens("low", 16384)).toBeLessThan(calibratedThinkingBudgetTokens("high", 16384));
    expect(calibratedThinkingBudgetTokens("xhigh", 16384)).toBeLessThan(16384);

    expect(recommendedReasoningDirective("agent", true, "off")).toContain("OFF");
    expect(recommendedReasoningDirective("agent", true, "high")).toContain("HIGH");
    expect(recommendedReasoningDirective("agent", false, "medium")).toContain("non-reasoning backends");
  });

  it("composes base system prompt with brain sections, workspace rules, environment, and intent guidance", async () => {
    const dir = makeTempDir("app-prompt-");
    writeFileSync(join(dir, "AGENTS.md"), "Always run targeted vitest tests after editing.", "utf8");
    const prompt = await buildComposedAgentSystemPrompt({
      baseSystemPrompt: "BASE_SYSTEM_PROMPT",
      baseCwd: dir,
      promptText: "/fix broken build",
      mode: "agent",
      model: { id: "claude-sonnet-4", provider: "anthropic", reasoning: true },
      thinkingLevel: "high",
      activeTools: ["read", "multiEdit", "toolSearch"],
    });
    expect(prompt).toContain("BASE_SYSTEM_PROMPT");
    expect(prompt).toContain("<workflowProtocol>");
    expect(prompt).toContain("<modelFamilyGuidance family=\"anthropic\">");
    expect(prompt).toContain("<workspaceRules>");
    expect(prompt).toContain("Always run targeted vitest tests");
    expect(prompt).toContain("<environment>");
    expect(prompt).toContain('<intentGuidance kind="fix">');
  });
});

describe("Copilot Parity — Phases 1-4 Tools & Infrastructure", () => {
  it("preserves multimodal image blocks inside registerGuardedTool", async () => {
    let registered: any;
    const mockPi = {
      registerTool: (def: unknown) => {
        registered = def;
      },
    };
    registerGuardedTool(mockPi as never, {
      name: "viewImage",
      label: "View image",
      description: "Read image",
      access: "readonly",
      executionMode: "parallel",
      parameters: { type: "object", properties: {} },
      execute: async () => ({
        content: [
          { type: "text", text: "Image info" },
          { type: "image", data: "Zm9v", mimeType: "image/png" },
        ],
      }),
    });
    const out = await registered.execute("tc-1", {});
    expect(out.content).toEqual([
      { type: "text", text: "Image info" },
      { type: "image", data: "Zm9v", mimeType: "image/png" },
    ]);
  });

  it("supports Gemini over-escape healing, expectedReplacements, and edit tool learning", () => {
    expect(unescapeOverEscapedString('const x = \\"hi\\";\\nreturn x;')).toBe('const x = "hi";\nreturn x;');
    const multi = applyHealedReplace("foo(); foo(); bar();", "foo()", "baz()", 2);
    expect(multi.matched).toBe(true);
    expect(multi.updatedContent).toBe("baz(); baz(); bar();");

    const escaped = applyHealedReplace('const msg = "ok";\n', 'const msg = \\"ok\\";\\n', 'const msg = "done";\n');
    expect(escaped.matched).toBe(true);
    expect(escaped.strategy).toBe("unescaped");

    recordModelEditOutcome("gpt-5", "apply_patch", false);
    recordModelEditOutcome("gpt-5", "apply_patch", false);
    expect(getLearnedPreferredEditTool("gpt-5")).toBe("multiEdit");
  });

  it("executes scoped /memories/ CRUD and blocks path traversal", async () => {
    const cwd = makeTempDir("app-mem-cwd-");
    const userMem = makeTempDir("app-mem-user-");

    await expect(
      executeScopedMemoryCommand({ command: "view", path: "/memories/../secret.txt" }, cwd, "sess1", userMem),
    ).rejects.toThrow(/traversal/i);

    await executeScopedMemoryCommand(
      { command: "create", path: "/memories/repo/architecture.md", file_text: "line1\nline2\n" },
      cwd,
      "sess1",
      userMem,
    );
    await executeScopedMemoryCommand(
      { command: "str_replace", path: "/memories/repo/architecture.md", old_str: "line2", new_str: "line2-updated" },
      cwd,
      "sess1",
      userMem,
    );
    const viewed = await executeScopedMemoryCommand(
      { command: "view", path: "/memories/repo/architecture.md" },
      cwd,
      "sess1",
      userMem,
    );
    expect(viewed).toContain("line2-updated");
  });

  it("discovers .vscode/tasks.json (JSONC) and package.json scripts, plus notebook/question/router helpers", async () => {
    const dir = makeTempDir("app-tasks-");
    mkdirSync(join(dir, ".vscode"), { recursive: true });
    writeFileSync(
      join(dir, ".vscode", "tasks.json"),
      `{\n  // comment\n  "version": "2.0.0",\n  "tasks": [{ "label": "build-app", "command": "npm run build", "group": "build", }]\n}\n`,
      "utf8",
    );
    writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { test: "vitest run" } }), "utf8");

    const tasks = await discoverWorkspaceTasks(dir);
    expect(tasks.some((t) => t.label === "build-app" && t.source === "tasks.json")).toBe(true);
    expect(tasks.some((t) => t.label === "npm: test" && t.source === "package.json")).toBe(true);

    expect(cellSourceText({ source: ["a\n", "b"] })).toBe("a\nb");
    expect(resolveCellId({ cell_type: "code" }, 2)).toBe("cell-2");

    const normalized = normalizeQuestionResult(
      [{ id: "q1", question: "Framework?" }],
      { cancelled: false, answers: { "Framework?": "Vite" } },
    );
    expect(normalized.answers.q1).toEqual({ selected: ["Vite"], freeText: null, skipped: false });

    const scoreImg = scoreToolRelevance({ name: "viewImage", description: "Inspect image file" } as never, "screenshot");
    expect(scoreImg).toBeGreaterThan(0);
  });
});

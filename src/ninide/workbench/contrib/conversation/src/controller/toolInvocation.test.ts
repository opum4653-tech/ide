/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import {
  extractCdPrefix,
  formatToolCardPresentation,
  formatToolGroupPresentation,
  isTerminalToolKind,
  normalizeTerminalInvocation,
  unwrapToolOutputText,
} from "./toolInvocation";
import type { ToolCallView } from "@ninide/ui-state/session-store";

describe("toolInvocation", () => {
  it("recognizes terminal tool kinds consistently", () => {
    expect(isTerminalToolKind("bash")).toBe(true);
    expect(isTerminalToolKind("run_terminal_command")).toBe(true);
    expect(isTerminalToolKind("powershell")).toBe(true);
    expect(isTerminalToolKind("execute_command")).toBe(true);
    expect(isTerminalToolKind("read_file")).toBe(false);
  });

  it("strips leading cd prefixes just like Copilot Chat extractCdPrefix", () => {
    expect(extractCdPrefix('cd "C:\\repo" && pnpm test', "bash")).toEqual({
      directory: "C:\\repo",
      command: "pnpm test",
    });
    expect(extractCdPrefix("Set-Location D:\\proj; git status", "powershell")).toEqual({
      directory: "D:\\proj",
      command: "git status",
    });
  });

  it("unwraps structured Pi/Anthropic JSON output and parses exit codes cleanly", () => {
    const raw = JSON.stringify({
      content: [{ type: "text", text: "line 1\nline 2\n<exited with exit code 2>" }],
    });
    expect(unwrapToolOutputText(raw)).toBe("line 1\nline 2\n<exited with exit code 2>");

    const tc: ToolCallView = {
      toolCallId: "tc-1",
      title: "bash",
      kind: "bash",
      status: "failed",
      startedAt: 1000,
      completedAt: 2250,
      rawInput: { command: "cd apps/web && pnpm build" },
      content: [{ type: "text", text: raw }],
    };

    const normalized = normalizeTerminalInvocation(tc);
    expect(normalized.presentedCommand).toBe("pnpm build");
    expect(normalized.cdDirectory).toBe("apps/web");
    expect(normalized.outputText).toBe("line 1\nline 2");
    expect(normalized.exitCode).toBe(2);
    expect(normalized.isFailed).toBe(true);
    expect(normalized.durationMs).toBe(1250);
  });

  it("formats Copilot Chat verbs and Exploring groups across active and completed states", () => {
    const readRunning: ToolCallView = {
      toolCallId: "r-1",
      title: "Read package.json",
      kind: "read_file",
      status: "in_progress",
      rawInput: { file_path: "package.json" },
      content: [],
    };
    const searchDone: ToolCallView = {
      toolCallId: "s-1",
      title: "grep",
      kind: "grep",
      status: "completed",
      rawInput: { pattern: "UnifiedChatCard" },
      content: [],
    };
    const editDone: ToolCallView = {
      toolCallId: "e-1",
      title: "edit",
      kind: "edit_file",
      status: "completed",
      rawInput: { file_path: "src/App.tsx" },
      content: [],
    };

    expect(formatToolCardPresentation(readRunning).verb).toBe("Reading");
    expect(formatToolCardPresentation({ ...readRunning, status: "completed" }).verb).toBe("Read");
    expect(formatToolCardPresentation(searchDone)).toMatchObject({
      category: "search",
      verb: "Searched",
      target: "UnifiedChatCard",
    });
    expect(formatToolCardPresentation(editDone)).toMatchObject({
      category: "edit",
      verb: "Edited",
      target: "src/App.tsx",
    });

    const exploring = formatToolGroupPresentation([readRunning, searchDone]);
    expect(exploring).toMatchObject({
      isExplore: true,
      isActive: true,
      verb: "Exploring",
      target: "1 file, 1 search",
      finished: 1,
      total: 2,
    });

    const mixedDone = formatToolGroupPresentation([{ ...readRunning, status: "completed" }, editDone]);
    expect(mixedDone).toMatchObject({
      isExplore: false,
      isAnalyze: false,
      isActive: false,
      verb: "Ran",
      target: "2 tools",
      finished: 2,
      total: 2,
    });
  });

  it("formats single and grouped analysis tools as Analyzing -> Analyzed", () => {
    const repoMapRunning: ToolCallView = {
      toolCallId: "an-1",
      title: "workspace_repomap",
      kind: "workspace_repomap",
      status: "in_progress",
      rawInput: { cwd: "src" },
      content: [],
    };
    const astDone: ToolCallView = {
      toolCallId: "an-2",
      title: "astTypecheck",
      kind: "astTypecheck",
      status: "completed",
      rawInput: { file: "src/index.ts" },
      content: [],
    };
    const readDone: ToolCallView = {
      toolCallId: "r-2",
      title: "read_file",
      kind: "read_file",
      status: "completed",
      rawInput: { file_path: "package.json" },
      content: [],
    };

    expect(formatToolCardPresentation(repoMapRunning)).toMatchObject({
      category: "analyze",
      verb: "Analyzing",
      target: "src",
      isActive: true,
    });
    expect(formatToolCardPresentation(astDone)).toMatchObject({
      category: "analyze",
      verb: "Analyzed",
      target: "src/index.ts",
      isActive: false,
    });
    expect(formatToolCardPresentation({ ...astDone, status: "failed" }).verb).toBe("Analysis failed");

    const analyzingGroup = formatToolGroupPresentation([repoMapRunning, readDone]);
    expect(analyzingGroup).toMatchObject({
      isExplore: false,
      isAnalyze: true,
      isActive: true,
      verb: "Analyzing",
      target: "1 analysis, 1 file",
      finished: 1,
      total: 2,
    });

    const analyzedGroup = formatToolGroupPresentation([{ ...repoMapRunning, status: "completed" }, astDone]);
    expect(analyzedGroup).toMatchObject({
      isExplore: false,
      isAnalyze: true,
      isActive: false,
      verb: "Analyzed",
      target: "2 analyses",
      finished: 2,
      total: 2,
    });
  });

  it("formats browserAgent sub-agent invocations using task verbs", () => {
    const running: ToolCallView = {
      toolCallId: "ba-1",
      title: "browserAgent",
      kind: "browserAgent",
      status: "in_progress",
      rawInput: { goal: "Audit localhost:3000", url: "http://localhost:3000" },
      content: [],
    };
    const done: ToolCallView = { ...running, status: "completed" };

    expect(formatToolCardPresentation(running)).toMatchObject({
      category: "task",
      verb: "Running in browser",
      isActive: true,
    });
    expect(formatToolCardPresentation(done)).toMatchObject({
      category: "task",
      verb: "Completed browser task",
      isActive: false,
    });
  });
});

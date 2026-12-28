/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import {
  extractCdPrefix,
  formatActivityGroupPresentation,
  formatToolCardPresentation,
  formatToolGroupPresentation,
  isTerminalToolKind,
  normalizeTerminalInvocation,
  unwrapToolOutputText,
} from "../toolInvocation";
import type { ToolCallView } from "@app/state/sessionStore";
import {
  extractSubagentResult,
  mergeSubagentWorkers,
  parseSubagentSpec,
} from "../tool/subagent";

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

  it("populates officialIconKey and clean verbs across terminal, write, web, memory, git, and question tools without redundant badges", () => {
    expect(
      formatToolCardPresentation({
        toolCallId: "b1",
        title: "bash",
        kind: "bash",
        status: "completed",
        rawInput: { command: "ls -la" },
        content: [],
      }),
    ).toMatchObject({ officialIconKey: "terminal-bash", verb: "Ran" });

    expect(
      formatToolCardPresentation({
        toolCallId: "p1",
        title: "powershell",
        kind: "powershell",
        status: "in_progress",
        rawInput: { command: "Get-Process" },
        content: [],
      }),
    ).toMatchObject({ officialIconKey: "terminal-powershell", verb: "Running" });

    expect(
      formatToolCardPresentation({
        toolCallId: "w1",
        title: "write",
        kind: "write",
        status: "in_progress",
        rawInput: { file_path: "src/App.tsx" },
        content: [],
      }),
    ).toMatchObject({ verb: "Writing", targetPath: "src/App.tsx" });

    expect(
      formatToolCardPresentation({
        toolCallId: "wf1",
        title: "web_fetch",
        kind: "web_fetch",
        status: "completed",
        rawInput: { url: "https://example.com" },
        content: [],
      }),
    ).toMatchObject({ officialIconKey: "globe", verb: "Fetched" });

    expect(
      formatToolCardPresentation({
        toolCallId: "m1",
        title: "memory",
        kind: "memory",
        status: "completed",
        rawInput: { command: "view" },
        content: [],
      }),
    ).toMatchObject({ officialIconKey: "memory", verb: "Updated memory" });

    expect(
      formatToolCardPresentation({
        toolCallId: "q1",
        title: "askQuestions",
        kind: "askQuestions",
        status: "in_progress",
        rawInput: {},
        content: [],
      }),
    ).toMatchObject({ officialIconKey: "question", verb: "Asking" });

    const gitPres = formatToolCardPresentation({
      toolCallId: "g1",
      title: "git_status",
      kind: "git_status",
      status: "completed",
      rawInput: {},
      content: [],
    });
    expect(gitPres).toMatchObject({ category: "read", verb: "Checked Git status", officialIconKey: "git" });

    const dirAnalyzePres = formatToolCardPresentation({
      toolCallId: "f1",
      title: "fsTree",
      kind: "fsTree",
      status: "completed",
      rawInput: { path: "C:/Users/Sajala/Downloads/dekora" },
      content: [],
    });
    expect(dirAnalyzePres).toMatchObject({ category: "analyze", verb: "Analyzed", officialIconKey: "analyze" });
    expect(dirAnalyzePres.targetPath).toBeUndefined();
  });

  it("formats OpenHands-parity activity groups for live active steps and multi-category settled summaries", () => {
    const readDone: ToolCallView = {
      toolCallId: "r1",
      title: "read",
      kind: "read",
      status: "completed",
      rawInput: { path: "src/app.ts" },
      content: [],
    };
    const bashRunning: ToolCallView = {
      toolCallId: "b1",
      title: "bash",
      kind: "bash",
      status: "in_progress",
      rawInput: { command: "pnpm vitest" },
      content: [],
    };

    const live = formatActivityGroupPresentation([readDone, bashRunning], true);
    expect(live).toMatchObject({
      isActive: true,
      verb: "Running",
      target: "pnpm vitest",
      showProgressRatio: true,
      finished: 1,
      total: 2,
    });

    const thinkingBetweenWithHistoricalThought = formatActivityGroupPresentation(
      [readDone],
      true,
      [
        { kind: "thought", text: "Tracing OpenHands event grouping across tool calls", complete: true },
        { kind: "tool_call" },
      ],
      Date.now(),
      undefined,
      undefined,
      { kind: "thinking" },
    );
    expect(thinkingBetweenWithHistoricalThought).toMatchObject({
      isActive: true,
      verb: "Read",
      target: "Thinking",
      showProgressRatio: false,
    });

    const trailingStreamingThoughtAfterTool = formatActivityGroupPresentation(
      [readDone],
      true,
      [
        { kind: "tool_call" },
        { kind: "thought", text: "Auditing remaining background worker rules", complete: false },
      ],
    );
    expect(trailingStreamingThoughtAfterTool).toMatchObject({
      isActive: true,
      verb: "Read",
      target: "Thinking · Auditing remaining background worker rules",
      showProgressRatio: false,
    });

    const retryingPresentation = formatActivityGroupPresentation(
      [readDone],
      true,
      undefined,
      10_000,
      "Thinking (5) FLASH: frozen focus",
      undefined,
      {
        kind: "retrying",
        attempt: 2,
        maxAttempts: 6,
        delayMs: 4000,
        startedAt: 8_000,
        reason: "Model unavailable",
      },
    );
    expect(retryingPresentation.verb).toBe("Model unavailable, retrying in 2s (attempt 2/6)");

    const pausedWithoutThought = formatActivityGroupPresentation([readDone], true);
    expect(pausedWithoutThought).toMatchObject({
      isActive: true,
      verb: "Read",
      target: "src/app.ts",
      showProgressRatio: false,
    });
    expect(pausedWithoutThought.target).not.toContain("steps done");

    const rangedRead = formatToolCardPresentation({
      toolCallId: "r2",
      title: "read",
      kind: "read",
      status: "completed",
      rawInput: { path: "sdk/utils.py", offset: 101, limit: 100 },
      content: [],
    });
    expect(rangedRead.target).toBe("sdk/utils.py #L101-200");
    expect(rangedRead.targetPath).toBe("sdk/utils.py");

    const settledMixed = formatActivityGroupPresentation(
      [
        { ...readDone, startedAt: 1_700_000_000_000, completedAt: 1_700_000_060_000 },
        { ...bashRunning, status: "completed", startedAt: 1_700_000_060_000, completedAt: 1_700_000_180_000 },
      ],
      false,
    );
    expect(settledMixed).toMatchObject({
      isActive: false,
      verb: "Checked app.ts & ran tests",
      target: "",
      detailSummary: "Read 1 file, ran 1 command",
      failedCount: 0,
      showProgressRatio: false,
      finished: 2,
      total: 2,
      elapsedMs: 180_000,
    });

    const settledGit = formatActivityGroupPresentation(
      [
        { toolCallId: "g1", title: "git_status", kind: "git_status", status: "completed", rawInput: {}, content: [] },
        { toolCallId: "g2", title: "bash", kind: "bash", status: "completed", rawInput: { command: "git diff --stat" }, content: [] },
      ],
      false,
    );
    expect(settledGit.verb).toBe("Reviewed Git status & diff");

    const grepTool: ToolCallView = {
      toolCallId: "s1",
      title: "grep",
      kind: "grep",
      status: "completed",
      rawInput: { pattern: "UnifiedChatCard" },
      content: [],
    };
    const settledSearchAndRead = formatActivityGroupPresentation(
      [
        grepTool,
        readDone,
        { ...readDone, toolCallId: "r2", rawInput: { path: "src/SeoHead.tsx" } },
      ],
      false,
    );
    expect(settledSearchAndRead.verb).toBe("Searched UnifiedChatCard & read 2 files");

    const settledWithThinkingTime = formatActivityGroupPresentation(
      [{ ...readDone, startedAt: 1_700_000_040_000, completedAt: 1_700_000_040_120 }],
      false,
      [{ kind: "thought", text: "Planning inspection" }, { kind: "tool_call" }],
      1_700_000_065_000,
      undefined,
      { startedAt: 1_700_000_000_000, completedAt: 1_700_000_065_000 },
    );
    expect(settledWithThinkingTime).toMatchObject({
      isActive: false,
      verb: "Read",
      target: "src/app.ts",
      elapsedMs: 65_000,
    });
  });

  it("prefers explicit backend durationMs over same-tick 1ms timestamps and counts live active elapsed time", () => {
    const batchedCmd: ToolCallView = {
      toolCallId: "cmd-1",
      title: "bash",
      kind: "bash",
      status: "completed",
      startedAt: 1000,
      completedAt: 1001,
      durationMs: 4250,
      rawInput: { command: "sed -n '1,20p' composer.css" },
      content: [],
    };
    const single = formatToolCardPresentation(batchedCmd, 9999);
    expect(single.durationMs).toBe(4250);

    const group = formatActivityGroupPresentation([
      batchedCmd,
      { ...batchedCmd, toolCallId: "cmd-2", durationMs: 1850 },
    ], false, undefined, 9999);
    expect(group.elapsedMs).toBe(6100);

    const live = formatActivityGroupPresentation([
      {
        toolCallId: "cmd-live",
        title: "bash",
        kind: "bash",
        status: "in_progress",
        startedAt: 10_000,
        rawInput: { command: "pnpm build" },
        content: [],
      },
    ], true, undefined, 13_400);
    expect(live.elapsedMs).toBe(3400);
  });

  it("formats subagent delegation tools as task cards with readable verbs, targets, and agent icons", () => {
    const batchRunning: ToolCallView = {
      toolCallId: "bt-1",
      title: "batchTask",
      kind: "batchTask",
      status: "in_progress",
      rawInput: {
        tasks: [
          { id: "t1", role: "explorer", goal: "Map chat card code" },
          { id: "t2", role: "reviewer", goal: "Review the card UI" },
        ],
      },
      content: [],
    };
    expect(formatToolCardPresentation(batchRunning)).toMatchObject({
      category: "task",
      verb: "Running subagent batch",
      target: "2 subagents · explorer, reviewer",
      officialIconKey: "agent",
      isActive: true,
    });

    const multiDone: ToolCallView = {
      toolCallId: "ma-1",
      title: "multiAgent",
      kind: "multiAgent",
      status: "completed",
      rawInput: {
        agents: [
          { agent: "explorer", task: "Find files" },
          { agent: "tester", task: "Run tests" },
        ],
      },
      content: [],
    };
    expect(formatToolCardPresentation(multiDone)).toMatchObject({
      category: "task",
      verb: "Ran subagents",
      target: "2 subagents · explorer, tester",
      officialIconKey: "agent",
    });

    const subRun: ToolCallView = {
      toolCallId: "sr-1",
      title: "subRun",
      kind: "subRun",
      status: "in_progress",
      rawInput: { goal: "Fix the toolbar", agent: "implementer" },
      content: [],
    };
    expect(formatToolCardPresentation(subRun)).toMatchObject({
      category: "task",
      verb: "Running subagent",
      target: "Fix the toolbar",
      officialIconKey: "agent",
    });

    const computerUse: ToolCallView = {
      toolCallId: "cu-1",
      title: "computerUse",
      kind: "computerUse",
      status: "completed",
      rawInput: { goal: "Open Notepad" },
      content: [],
    };
    expect(formatToolCardPresentation(computerUse)).toMatchObject({
      category: "task",
      verb: "Used computer",
      target: "Open Notepad",
      officialIconKey: "agent",
    });

    const teamSpawn: ToolCallView = {
      toolCallId: "ts-1",
      title: "teamSpawn",
      kind: "teamSpawn",
      status: "completed",
      rawInput: { name: "reviewer", goal: "Check the diff" },
      content: [],
    };
    expect(formatToolCardPresentation(teamSpawn)).toMatchObject({
      category: "task",
      verb: "Spawned teammate",
      target: "Check the diff",
      officialIconKey: "agent",
    });
  });

  it("parses batch subagent specs and merges structured worker results", () => {
    const spec = parseSubagentSpec("batchTask", {
      tasks: [
        { id: "t1", role: "explorer", goal: "Map code" },
        { id: "t2", role: "reviewer", goal: "Review UI" },
      ],
    });
    expect(spec.workers.map((worker) => worker.id)).toEqual(["t1", "t2"]);
    expect(spec.workers[0]?.label).toBe("explorer");

    const tc: ToolCallView = {
      toolCallId: "bt-2",
      title: "batchTask",
      kind: "batchTask",
      status: "completed",
      rawInput: {
        tasks: [
          { id: "t1", role: "explorer", goal: "Map code" },
          { id: "t2", role: "reviewer", goal: "Review UI" },
        ],
      },
      content: [
        {
          type: "text",
          text: JSON.stringify({
            ok: false,
            counts: { completed: 1, failed: 1 },
            results: {
              t1: { status: "completed", output: "Done mapping" },
              t2: { status: "failed", output: "Test failed" },
            },
          }),
        },
      ],
    };
    const result = extractSubagentResult(tc);
    expect(result.ok).toBe(false);
    expect(result.counts).toEqual({ completed: 1, failed: 1 });

    const merged = mergeSubagentWorkers(spec.workers, result.workers);
    expect(merged.map((worker) => worker.status)).toEqual(["completed", "failed"]);
    expect(merged[0]?.output).toBe("Done mapping");
    expect(merged[1]?.goal).toBe("Review UI");
  });

  it("extracts exact clamped lineRange and displayFileName for clickable #Lstart-end file cards", () => {
    const clampedRead = formatToolCardPresentation({
      toolCallId: "read-clamped",
      title: "read",
      kind: "read",
      status: "completed",
      rawInput: { path: "src/app/state/sessionStore.ts", offset: 415, limit: 200, startLine: 415, endLine: 490 },
      content: [],
    });
    expect(clampedRead.displayFileName).toBe("sessionStore.ts");
    expect(clampedRead.lineRangeSuffix).toBe("#L415-490");
    expect(clampedRead.startLine).toBe(415);
    expect(clampedRead.endLine).toBe(490);
    expect(clampedRead.target).toBe("src/app/state/sessionStore.ts #L415-490");
    expect(clampedRead.targetPath).toBe("src/app/state/sessionStore.ts");
  });
});

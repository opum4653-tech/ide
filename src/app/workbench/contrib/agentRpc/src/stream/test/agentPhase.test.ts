/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { IDLE_PHASE, phaseLabel, phaseReducer } from "../agentPhase";

describe("agentPhase dynamic state machine", () => {
  it("starts at Working instead of Thinking and tracks Thinking, tool categories, and Explaining", () => {
    let phase = phaseReducer(IDLE_PHASE, { type: "agent_start" });
    expect(phase.kind).toBe("working");
    expect(phaseLabel(phase)).toBe("Working");

    phase = phaseReducer(phase, { type: "thought_delta" });
    expect(phase.kind).toBe("thinking");
    expect(phaseLabel(phase)).toBe("Thinking");

    phase = phaseReducer(phase, { type: "tool_start", toolCallId: "t1", toolName: "grep" });
    expect(phaseLabel(phase)).toBe("Searching");

    phase = phaseReducer(phase, { type: "tool_end", toolCallId: "t1", status: "completed" });
    expect(phaseLabel(phase)).toBe("Working");

    phase = phaseReducer(phase, { type: "text_delta" });
    expect(phase.kind).toBe("explaining");
    expect(phaseLabel(phase)).toBe("Writing");

    phase = phaseReducer(phase, { type: "agent_end" });
    expect(phase).toEqual(IDLE_PHASE);

    const bashPhase = phaseReducer(IDLE_PHASE, { type: "tool_start", toolCallId: "b1", toolName: "bash" });
    expect(phaseLabel(bashPhase)).toBe("Running Bash");
    const pwshPhase = phaseReducer(IDLE_PHASE, { type: "tool_start", toolCallId: "p1", toolName: "powershell" });
    expect(phaseLabel(pwshPhase)).toBe("Running PowerShell");
    const writePhase = phaseReducer(IDLE_PHASE, { type: "tool_start", toolCallId: "w1", toolName: "write_file" });
    expect(phaseLabel(writePhase)).toBe("Writing");
    const gitPhase = phaseReducer(IDLE_PHASE, { type: "tool_start", toolCallId: "g1", toolName: "scmChanges" });
    expect(phaseLabel(gitPhase)).toBe("Checking Git");
  });

  it("summarizes parallel explore vs mixed running tools accurately", () => {
    let phase = phaseReducer(IDLE_PHASE, { type: "tool_start", toolCallId: "a", toolName: "read" });
    expect(phaseLabel(phase)).toBe("Reading");

    phase = phaseReducer(phase, { type: "tool_start", toolCallId: "b", toolName: "searchSubagent" });
    expect(phaseLabel(phase)).toBe("Exploring 2 items");

    phase = phaseReducer(phase, { type: "tool_start", toolCallId: "c", toolName: "multiEdit" });
    expect(phaseLabel(phase)).toBe("Running 3 tools");
  });

  it("classifies AST, RepoMap, fsTree, and diagnostics tools as Analyzing", () => {
    let phase = phaseReducer(IDLE_PHASE, { type: "tool_start", toolCallId: "a1", toolName: "workspace_repomap" });
    expect(phaseLabel(phase)).toBe("Analyzing");

    phase = phaseReducer(phase, { type: "tool_start", toolCallId: "a2", toolName: "read_file" });
    expect(phaseLabel(phase)).toBe("Analyzing 2 items");

    phase = phaseReducer(phase, { type: "tool_start", toolCallId: "a3", toolName: "astTypecheck" });
    expect(phaseLabel(phase)).toBe("Analyzing 3 items");
  });

  it("tracks retry_start countdown labels and clears cleanly on retry_end", () => {
    const startMs = Date.now();
    let phase = phaseReducer(IDLE_PHASE, {
      type: "retry_start",
      attempt: 1,
      maxAttempts: 6,
      delayMs: 3000,
      reason: "Model currently unavailable",
    });
    expect(phase.kind).toBe("retrying");
    expect(phaseLabel(phase, startMs + 1000)).toMatch(/^Model unavailable, retrying in \ds \(attempt 1\/6\)$/);

    phase = phaseReducer(phase, { type: "retry_end" });
    expect(phase.kind).toBe("working");
    expect(phaseLabel(phase)).toBe("Working");
  });
});

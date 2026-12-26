/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { optionalThinkingLevel, thinkingLevel } from "../../../../../code/electronMain/ipc/validation";
import { BackgroundSummarizer, buildStructuredCompactionPrompt } from "../../../../../code/electronMain/host/context/backgroundSummarizer";
import { querySemanticCodeChunks } from "../../../../../code/electronMain/host/context/chunkIndex";
import { getBackgroundSummarizer } from "../../../../../code/electronMain/host/context/compaction";
import { maybeTriggerBackgroundCompaction } from "../../../../../code/electronMain/host/context/compactionTrigger";
import { buildIntentGuidanceSection } from "../../../../../code/electronMain/host/context/intentPrompts";
import { buildAgentBrainSections, detectModelFamily } from "../../../../../code/electronMain/host/context/modelPrompts";
import {
  formatWorkingMemoryBlock,
  recordFileEdit,
  recordToolFailure,
  recordVerification,
  resetWorkingMemory,
} from "../../../../../code/electronMain/host/context/sessionTracker";
import { extractThinkingBlock } from "../../../../../code/electronMain/host/context/thinkingState";
import { applyHealedReplace } from "../../../common/tools/fs/write/editHealing";
import { applyAtomicMultiEdit, getPreferredEditGuidance, prepareMultiEditArguments, recordEditToolOutcome } from "../../../node/tools/fs/write/multiEditTool";
import { resolveExactOldTextSlice } from "../../../node/tools/guard/runtime/editInterceptor";
import { registerLoopBreaker } from "../../../node/tools/guard/runtime/loopBreaker";
import { analyzeTerminalFailure } from "../../../common/tools/terminal/output/terminalQuickFix";
import { parseTestFailuresFromLog } from "../../../node/tools/toolchain/build/testFailureTool";
import { condenseCommandOutput, runExecutionSubagentCommands } from "../../../node/subagents/execution/runtimeIndex";
import { runSearchSubagentQuery } from "../../../node/subagents/search/runtimeIndex";

describe("agent brain upgrade (Copilot parity)", () => {
  beforeEach(() => {
    resetWorkingMemory("C:/repo");
  });

  it("classifies model families and emits mode-aware brain sections + linkification", () => {
    expect(detectModelFamily("claude-sonnet-4-6", "anthropic")).toBe("anthropic");
    expect(detectModelFamily("gpt-5.3-codex", "openai")).toBe("openai");
    expect(detectModelFamily("gemini-2.5-pro", "google")).toBe("gemini");
    expect(detectModelFamily("deepseek/deepseek-v4.1-flash:free", "sandbase")).toBe("deepseek");
    expect(detectModelFamily("custom-model")).toBe("default");

    const agentPrompt = buildAgentBrainSections({
      mode: "agent",
      modelId: "deepseek/deepseek-v4.1-flash:free",
      activeTools: ["read", "edit", "multiEdit", "toolSearch"],
      cwd: "C:/repo",
    }).join("\n");
    expect(agentPrompt).toContain("<agentIdentity>");
    expect(agentPrompt).toContain("<workflowProtocol>");
    expect(agentPrompt).toContain('family="deepseek"');
    expect(agentPrompt).toContain("<outputFormatting>");
    expect(agentPrompt).toContain("searchSubagent");
    expect(agentPrompt).toContain("executionSubagent");

    const askPrompt = buildAgentBrainSections({
      mode: "ask",
      modelId: "claude-sonnet-4-6",
      activeTools: ["read"],
      cwd: "C:/repo",
    }).join("\n");
    expect(askPrompt).toContain('mode="ask"');
    expect(askPrompt).toContain("strictly read-only");
  });

  it("aligns thinking levels including minimal and xhigh and normalizes reasoning payloads", () => {
    expect(thinkingLevel("minimal")).toBe("minimal");
    expect(thinkingLevel("xhigh")).toBe("xhigh");
    expect(optionalThinkingLevel(undefined)).toBeUndefined();
    expect(extractThinkingBlock({ reasoning_opaque: "op-1", reasoning_text: "trace" })).toEqual({
      id: "op-1",
      text: "trace",
      encrypted: "op-1",
    });
    expect(extractThinkingBlock({ thinking: "step", signature: "sig-9" })).toEqual({
      id: "sig-9",
      text: "step",
    });
  });

  it("heals CRLF and trailing whitespace drift and executes atomic multiEdit safely", async () => {
    const crlf = "function greet() {\r\n  return 'hello';  \r\n}\r\n";
    const healed = applyHealedReplace(
      crlf,
      "function greet() {\n  return 'hello';\n}",
      "function greet() {\n  return 'world';\n}",
    );
    expect(healed.matched).toBe(true);
    expect(healed.strategy).toBe("trimmedLines");
    expect(healed.updatedContent).toBe("function greet() {\r\n  return 'world';\r\n}\r\n");

    const ambiguous = applyHealedReplace("dup\ndup\n", "dup", "one");
    expect(ambiguous.matched).toBe(false);
    expect(ambiguous.ambiguous).toBe(true);
    expect(ambiguous.occurrences).toBe(2);

    const tmp = mkdtempSync(join(os.tmpdir(), "app-multiedit-"));
    try {
      const f1 = join(tmp, "a.ts");
      const f2 = join(tmp, "b.ts");
      writeFileSync(f1, "export const A = 1;\r\n", "utf8");
      writeFileSync(f2, "export const B = 2;\n", "utf8");

      await expect(
        applyAtomicMultiEdit(tmp, [
          { path: "a.ts", oldText: "export const A = 1;", newText: "export const A = 10;" },
          { path: "b.ts", oldText: "MISSING_LINE", newText: "export const B = 20;" },
        ]),
      ).rejects.toThrow("did not match");
      expect(readFileSync(f1, "utf8")).toBe("export const A = 1;\r\n");

      const ok = await applyAtomicMultiEdit(tmp, [
        { path: "a.ts", oldText: "export const A = 1;", newText: "export const A = 10;" },
        { path: "b.ts", oldText: "export const B = 2;", newText: "export const B = 20;" },
      ]);
      expect(ok.modifiedFiles).toHaveLength(2);
      expect(readFileSync(f1, "utf8")).toBe("export const A = 10;\r\n");
      expect(readFileSync(f2, "utf8")).toBe("export const B = 20;\n");

      recordEditToolOutcome("deepseek", "multiEdit", true);
      recordEditToolOutcome("deepseek", "multiEdit", true);
      expect(getPreferredEditGuidance("deepseek")).toContain("multiEdit");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("runs searchSubagent and executionSubagent with condensed output and structured summarizer", async () => {
    const tmp = mkdtempSync(join(os.tmpdir(), "app-subagents-"));
    try {
      writeFileSync(join(tmp, "sample.ts"), "export function findTargetNeedle() {\n  return 42;\n}\n", "utf8");
      const searchRes = await runSearchSubagentQuery(tmp, "findTargetNeedle");
      expect(searchRes.files).toContain("sample.ts");
      expect(searchRes.matches[0]).toMatchObject({ file: "sample.ts", line: 1 });

      const noisy = Array.from({ length: 80 }, (_, i) => (i === 40 ? "TS2322: bad assign" : `noise line ${i}`)).join("\n");
      const condensed = condenseCommandOutput(noisy, 20);
      expect(condensed).toContain("TS2322: bad assign");

      const execRes = await runExecutionSubagentCommands(tmp, ["echo copilot-brain-ok"]);
      expect(execRes.ok).toBe(true);
      expect(execRes.digest).toContain("<final_answer>");
      expect(execRes.digest).toContain("copilot-brain-ok");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }

    const summarizer = new BackgroundSummarizer();
    expect(summarizer.state).toBe("Idle");
    summarizer.start(async () => ({ summary: "done summary", completedAt: Date.now() }));
    expect(summarizer.state).toBe("InProgress");
    await summarizer.waitForCompletion();
    expect(summarizer.state).toBe("Completed");
    expect(summarizer.consumeAndReset()?.summary).toBe("done summary");
    expect(summarizer.state).toBe("Idle");
    expect(buildStructuredCompactionPrompt(["extra"]).toString()).toContain("Continuation Plan");
  });

  it("tracks working memory and detects ping-pong oscillations + error recovery hints", () => {
    recordFileEdit("C:/repo", "C:/repo/src/index.ts");
    recordVerification("C:/repo", { tool: "testRun", ok: true, target: "src/index.test.ts" });
    recordToolFailure("C:/repo", "edit", "Target mismatch in index.ts");

    const summary = formatWorkingMemoryBlock("C:/repo");
    expect(summary).toContain("<workingMemory>");
    expect(summary).toContain("src/index.ts");
    expect(summary).toContain("testRun (src/index.test.ts): PASS");
    expect(summary).toContain("edit: Target mismatch in index.ts");

    const handlers = new Map<string, (...args: any[]) => any>();
    const mockPi = {
      on(ev: string, fn: (...args: any[]) => any) {
        handlers.set(ev, fn);
      },
    } as unknown as ExtensionAPI;

    registerLoopBreaker(mockPi, "C:/repo");
    const toolCall = handlers.get("tool_call")!;
    const toolResult = handlers.get("tool_result")!;

    const a = { toolName: "read", input: { path: "a.ts" } };
    const b = { toolName: "read", input: { path: "b.ts" } };
    expect(toolCall(a)).toBeUndefined();
    expect(toolCall(b)).toBeUndefined();
    expect(toolCall(a)).toBeUndefined();
    expect(toolCall(b)).toBeUndefined();
    expect(toolCall(a)).toBeUndefined();
    const blocked = toolCall(b);
    expect(blocked?.block).toBe(true);
    expect(blocked?.reason).toContain("alternation loop");

    const recovered = toolResult({
      toolName: "edit",
      isError: true,
      content: [{ type: "text", text: "Target not found" }],
    });
    const combined = JSON.stringify(recovered?.content ?? []);
    expect(combined).toContain("<toolRecoveryHint");
    expect(combined).toContain("Re-read the target file section");
  });

  it("supports native edit slice healing, live 80% compaction trigger, semantic chunks, quick-fix, and slash intents", async () => {
    const disk = "const alpha = 1;  \r\nconst beta = 2;\r\n";
    const resolved = resolveExactOldTextSlice(disk, "const alpha = 1;\nconst beta = 2;");
    expect(resolved?.eol).toBe("\r\n");
    expect(resolved?.exactSlice).toBe("const alpha = 1;  \r\nconst beta = 2;");

    const bgCwd = mkdtempSync(join(os.tmpdir(), "app-bg-"));
    try {
      expect(maybeTriggerBackgroundCompaction({ cwd: bgCwd, promptTokens: 50_000, contextWindow: 100_000 })).toBe(false);
      expect(maybeTriggerBackgroundCompaction({ cwd: bgCwd, promptTokens: 85_000, contextWindow: 100_000 })).toBe(true);
      const summarizer = getBackgroundSummarizer(bgCwd);
      await summarizer.waitForCompletion();
      expect(summarizer.state).toBe("Completed");
      expect(summarizer.consumeAndReset()?.summary).toContain("85%");

      writeFileSync(
        join(bgCwd, "authHandler.ts"),
        "export function verifyTokenSignature(token: string) {\n  return token.startsWith('Bearer ');\n}\n",
        "utf8",
      );
      const chunks = await querySemanticCodeChunks(bgCwd, "verifyTokenSignature");
      expect(chunks.length).toBeGreaterThan(0);
      expect(chunks[0]!.file).toBe("authHandler.ts");
    } finally {
      rmSync(bgCwd, { recursive: true, force: true });
    }

    expect(analyzeTerminalFailure("pnpm test", "pnpm.ps1 cannot be loaded because running scripts is disabled on this system", 1)).toContain("node ./node_modules");
    expect(parseTestFailuresFromLog("FAIL src/foo.test.ts\nAssertionError: expected 1 at src/foo.test.ts:12:5")[0]).toMatchObject({
      suite: "src/foo.test.ts",
      location: "src/foo.test.ts:12",
    });
    expect(buildIntentGuidanceSection("/fix broken build")).toContain('kind="fix"');
    expect(buildIntentGuidanceSection("/explain UnifiedChatCard")).toContain('kind="explain"');

    const stringified = prepareMultiEditArguments({
      edits: '[{"path":"a.ts","oldText":"x,y","newText":"a,b",}]',
    }) as { edits?: Array<{ path: string; oldText: string; newText: string }> };
    expect(Array.isArray(stringified.edits)).toBe(true);
    expect(stringified.edits?.[0]).toEqual({ path: "a.ts", oldText: "x,y", newText: "a,b" });

    const singleObj = prepareMultiEditArguments({
      edits: { path: "b.ts", oldText: "old", newText: "new" },
    }) as { edits?: Array<{ path: string }> };
    expect(singleObj.edits).toHaveLength(1);
    expect(singleObj.edits?.[0]?.path).toBe("b.ts");
  });
});

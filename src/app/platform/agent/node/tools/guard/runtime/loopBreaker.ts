/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { LRUCache } from "lru-cache";
import { createHash } from "node:crypto";
import { getAgentRuntimeConfig } from "../../../agent/agentRuntimeConfig";
import { defaultAgentWorkspaceDir } from "../../../agent/agentPaths";
import { recordToolFailure } from "../../../context/sessionTracker";
import { analyzeTerminalFailure } from "../../../../common/tools/terminal/output/terminalQuickFix";

const MAX_IDENTICAL_REPEATS = 3;
const OSCILLATION_WINDOW = 6;

const EDIT_TOOLS = new Set(["edit", "multiEdit", "apply_patch", "write", "astRename"]);
const SHELL_TOOLS = new Set(["bash", "powershell", "pwsh", "execute_command", "run_terminal_command", "executionSubagent"]);

function recoveryHintForFailure(toolName: string, text: string, streak: number): string {
  if (/Path escapes workspace root/i.test(text)) {
    return "Target path lies outside the workspace root. Verify the exact path or switch session permission to Full Access / System read scope before retrying.";
  }
  if (/ENOENT|no such file|cannot find the path/i.test(text)) {
    return "The file path does not exist. On Windows use drive-letter syntax (e.g. C:/dir/file, never /C:/...) and locate the exact path with `find` or `ls` first.";
  }
  if (EDIT_TOOLS.has(toolName)) {
    return "Re-read the target file section with `read` to verify exact whitespace and line contents before re-applying the edit.";
  }
  if (SHELL_TOOLS.has(toolName)) {
    const quickFix = analyzeTerminalFailure("", text);
    if (streak >= 2 && quickFix) {
      return `${quickFix} (failed ${streak} times consecutively — change approach instead of repeating the same command).`;
    }
    return quickFix || "Inspect stderr and exit status carefully before running a follow-up command.";
  }
  if (streak >= 2) {
    return `Tool '${toolName}' failed ${streak} times in a row. Inspect inputs and prerequisites or switch to an alternative inspection strategy.`;
  }
  return "";
}

function extractResultText(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return content
    .map((c) => (c && typeof c === "object" && "text" in c && typeof (c as { text?: unknown }).text === "string"
      ? (c as { text: string }).text
      : ""))
    .filter(Boolean)
    .join("\n");
}

function isOscillatingPattern(recent: readonly string[]): boolean {
  if (recent.length < OSCILLATION_WINDOW) return false;
  const tail = recent.slice(-OSCILLATION_WINDOW);
  const a = tail[0];
  const b = tail[1];
  if (!a || !b || a === b) return false;
  return tail[2] === a && tail[3] === b && tail[4] === a && tail[5] === b;
}

interface SessionLoopState {
  counts: Map<string, number>;
  failureStreaks: Map<string, number>;
  recentSignatures: string[];
}

function resolveCtxSessionId(ctx: unknown): string {
  const rec = ctx as { sessionManager?: { getSessionId?: () => string }; sessionId?: string } | undefined;
  return rec?.sessionManager?.getSessionId?.() ?? rec?.sessionId ?? "default";
}

function resolveCtxCwd(ctx: unknown, fallbackCwd: string): string {
  const rec = ctx as { cwd?: string } | undefined;
  return rec?.cwd && typeof rec.cwd === "string" ? rec.cwd : fallbackCwd;
}

export function registerLoopBreaker(ninsorAgent: ExtensionAPI, baseCwd: string = defaultAgentWorkspaceDir()): void {
  const bySession = new LRUCache<string, SessionLoopState>({ max: 12 });

  function stateFor(sessionId: string): SessionLoopState {
    let entry = bySession.get(sessionId);
    if (!entry) {
      entry = {
        counts: new Map<string, number>(),
        failureStreaks: new Map<string, number>(),
        recentSignatures: [],
      };
      bySession.set(sessionId, entry);
    }
    return entry;
  }

  ninsorAgent.on("session_shutdown", (_event, ctx) => {
    bySession.delete(resolveCtxSessionId(ctx));
  });

  ninsorAgent.on("agent_start", (_event, ctx) => {
    const sid = resolveCtxSessionId(ctx);
    const s = stateFor(sid);
    s.counts.clear();
    s.failureStreaks.clear();
    s.recentSignatures.length = 0;
  });

  ninsorAgent.on("tool_call", (event, ctx) => {
    const runtimeCfg = getAgentRuntimeConfig();
    if (!runtimeCfg.loopBreakerEnabled) return undefined;
    const maxRepeats = Math.max(2, Math.min(10, runtimeCfg.loopBreakerMaxRepeats || MAX_IDENTICAL_REPEATS));
    const s = stateFor(resolveCtxSessionId(ctx));
    const raw = JSON.stringify({ toolName: event.toolName, input: event.input ?? {} });
    const sig = createHash("sha1").update(raw).digest("hex");
    const nextCount = (s.counts.get(sig) ?? 0) + 1;
    s.counts.set(sig, nextCount);
    s.recentSignatures.push(sig);
    if (s.recentSignatures.length > 16) s.recentSignatures.shift();

    if (nextCount > maxRepeats) {
      return {
        block: true,
        reason: `[loopBreaker] Tool '${event.toolName}' was called ${nextCount} times (limit ${maxRepeats}) with identical arguments. Inspect the prior output, read the file directly, or try a different approach.`,
      };
    }

    if (isOscillatingPattern(s.recentSignatures)) {
      return {
        block: true,
        reason: `[loopBreaker] Detected repeating alternation loop ending on '${event.toolName}'. Step back, review prior tool results, and choose a different strategy.`,
      };
    }
    return undefined;
  });

  ninsorAgent.on("tool_result", (event, ctx) => {
    const s = stateFor(resolveCtxSessionId(ctx));
    if (!event.isError) {
      s.failureStreaks.delete(event.toolName);
      return undefined;
    }

    const streak = (s.failureStreaks.get(event.toolName) ?? 0) + 1;
    s.failureStreaks.set(event.toolName, streak);
    const resultText = extractResultText(event.content);
    recordToolFailure(resolveCtxCwd(ctx, baseCwd), event.toolName, resultText || "Tool returned error");

    const hint = recoveryHintForFailure(event.toolName, resultText, streak);
    if (!hint) return undefined;

    const content = Array.isArray(event.content) ? [...event.content] : [];
    content.push({
      type: "text" as const,
      text: `\n<toolRecoveryHint tool="${event.toolName}" streak="${streak}">\n${hint}\n</toolRecoveryHint>`,
    });
    return { content };
  });
}

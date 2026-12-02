/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createHash } from "node:crypto";
import { recordToolFailure, resetWorkingMemory } from "../context/sessionTracker";
import { analyzeTerminalFailure } from "../terminal/terminalQuickFix";

const MAX_IDENTICAL_REPEATS = 3;
const OSCILLATION_WINDOW = 6;

const EDIT_TOOLS = new Set(["edit", "multiEdit", "apply_patch", "write", "astRename"]);
const SHELL_TOOLS = new Set(["bash", "powershell", "pwsh", "execute_command", "run_terminal_command", "executionSubagent"]);

function recoveryHintForFailure(toolName: string, text: string, streak: number): string {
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

export function registerLoopBreaker(pi: ExtensionAPI, baseCwd: string = process.cwd()): void {
  const counts = new Map<string, number>();
  const failureStreaks = new Map<string, number>();
  const recentSignatures: string[] = [];

  pi.on("agent_start", () => {
    counts.clear();
    failureStreaks.clear();
    recentSignatures.length = 0;
    resetWorkingMemory(baseCwd);
  });

  pi.on("tool_call", (event) => {
    const raw = JSON.stringify({ toolName: event.toolName, input: event.input ?? {} });
    const sig = createHash("sha1").update(raw).digest("hex");
    const nextCount = (counts.get(sig) ?? 0) + 1;
    counts.set(sig, nextCount);
    recentSignatures.push(sig);
    if (recentSignatures.length > 16) recentSignatures.shift();

    if (nextCount > MAX_IDENTICAL_REPEATS) {
      return {
        block: true,
        reason: `[loopBreaker] Tool '${event.toolName}' was called ${nextCount} times with identical arguments. Inspect the prior output, read the file directly, or try a different approach.`,
      };
    }

    if (isOscillatingPattern(recentSignatures)) {
      return {
        block: true,
        reason: `[loopBreaker] Detected repeating alternation loop ending on '${event.toolName}'. Step back, review prior tool results, and choose a different strategy.`,
      };
    }
    return undefined;
  });

  pi.on("tool_result", (event) => {
    if (!event.isError) {
      failureStreaks.delete(event.toolName);
      return undefined;
    }

    const streak = (failureStreaks.get(event.toolName) ?? 0) + 1;
    failureStreaks.set(event.toolName, streak);
    const resultText = extractResultText(event.content);
    recordToolFailure(baseCwd, event.toolName, resultText || "Tool returned error");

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

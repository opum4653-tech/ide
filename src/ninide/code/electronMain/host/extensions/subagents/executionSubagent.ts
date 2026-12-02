/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { resolveToolPath } from "../fs/paths";
import { analyzeTerminalFailure } from "../terminal/terminalQuickFix";
import { registerGuardedTool } from "../toolSafety";
import { runToolchainCommand } from "../toolchain/exec";

const HIGH_SIGNAL_LINE_RE = /(error\b|failed\b|exception\b|TS\d{4}:|ERR!|PASS\b|FAIL\b|✓|×|built in|exit code)/i;

export function condenseCommandOutput(raw: string, maxLines = 45): string {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0);
  if (lines.length <= maxLines) {
    return lines.join("\n");
  }
  const signals = lines.filter((l) => HIGH_SIGNAL_LINE_RE.test(l)).slice(-Math.floor(maxLines * 0.6));
  const tail = lines.slice(-Math.floor(maxLines * 0.4));
  const merged = [...new Set([...signals, ...tail])];
  return [`[... ${lines.length - merged.length} lines condensed ...]`, ...merged].join("\n");
}

export async function runExecutionSubagentCommands(
  cwd: string,
  commands: readonly string[],
  timeoutMs = 120_000,
  signal?: AbortSignal,
): Promise<{
  ok: boolean;
  steps: Array<{
    command: string;
    exitCode: number;
    durationMs: number;
    excerpt: string;
  }>;
  digest: string;
}> {
  const steps: Array<{
    command: string;
    exitCode: number;
    durationMs: number;
    excerpt: string;
  }> = [];

  for (const rawCmd of commands) {
    const command = rawCmd.trim();
    if (!command) continue;
    const isWin = process.platform === "win32";
    const shellBin = isWin ? "powershell.exe" : "/bin/sh";
    const shellArgs = isWin ? ["-NoProfile", "-Command", command] : ["-lc", command];
    const res = await runToolchainCommand(shellBin, shellArgs, cwd, timeoutMs, signal);
    const combined = [res.stdout, res.stderr].filter(Boolean).join("\n");
    const excerpt = condenseCommandOutput(combined);
    steps.push({
      command,
      exitCode: res.exitCode,
      durationMs: res.durationMs,
      excerpt,
    });
    if (res.exitCode !== 0) {
      break;
    }
  }

  const ok = steps.length > 0 && steps.every((s) => s.exitCode === 0);
  const body = steps
    .map((s) => {
      const quickFix = s.exitCode !== 0 ? analyzeTerminalFailure(s.command, s.excerpt, s.exitCode) : "";
      return `Command: ${s.command}\nExit Code: ${s.exitCode} (${s.durationMs}ms)\nSummary: ${
        s.exitCode === 0 ? "Succeeded." : "Failed; relevant log excerpt:"
      }${s.excerpt ? `\n${s.excerpt}` : ""}${quickFix ? `\n<quickFix>${quickFix}</quickFix>` : ""}`;
    })
    .join("\n\n");

  return {
    ok,
    steps,
    digest: `<final_answer>\n${body || "No commands executed."}\n</final_answer>`,
  };
}

/**
 * Mirrors VS Code Copilot Chat `ExecutionSubagentTool` & `ExecutionSubagentPrompt`:
 * executes command sequences cleanly and returns compact `<final_answer>` digests so verbose
 * build/test logs do not bloat the main conversation context window.
 */
export function registerExecutionSubagent(pi: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(pi, {
    name: "executionSubagent",
    label: "Condensed terminal execution subagent",
    description:
      "Execute one or more sequential shell/build/test commands and return a condensed <final_answer> digest highlighting exit codes, test summaries, and error lines.",
    access: "exec",
    timeoutMs: 180_000,
    parameters: {
      type: "object",
      properties: {
        commands: {
          type: "array",
          items: { type: "string" },
          description: "Ordered list of commands to run sequentially (stops on first non-zero exit)",
        },
        command: {
          type: "string",
          description: "Single command to run if commands array is not provided",
        },
        cwd: {
          type: "string",
          description: "Optional working directory (defaults to workspace root)",
        },
      },
    },
    execute: async (_id, params, signal) => {
      const cwd = resolveToolPath(baseCwd, params.cwd);
      const list = Array.isArray(params.commands)
        ? params.commands.map((c) => String(c))
        : typeof params.command === "string" && params.command.trim()
          ? [params.command]
          : [];
      if (list.length === 0) throw new Error("'command' or 'commands' is required.");

      const res = await runExecutionSubagentCommands(cwd, list, 120_000, signal);
      return {
        content: [{ type: "text", text: res.digest }],
        isError: !res.ok,
        details: { ok: res.ok, steps: res.steps },
      };
    },
  });
}

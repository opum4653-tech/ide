/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { analyzeTerminalFailure } from "../../../../tools/src/terminal/output/terminalQuickFix";
import { runToolchainCommand } from "../../../../tools/src/toolchain/build/exec";
import { condenseCommandOutput } from "./output";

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

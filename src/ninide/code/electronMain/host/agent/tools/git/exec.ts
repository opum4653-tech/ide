/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from "node:child_process";

export interface GitCommandResult {
  stdout: string;
  stderr: string;
}

export function runGitCommand(
  args: readonly string[],
  cwd: string,
  timeoutMs = 20_000,
): Promise<GitCommandResult> {
  return new Promise((resolvePromise, rejectPromise) => {
    execFile(
      "git",
      [...args],
      {
        cwd,
        timeout: timeoutMs,
        maxBuffer: 10 * 1024 * 1024,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      },
      (error, stdout, stderr) => {
        if (error) {
          rejectPromise(new Error(stderr.trim() || stdout.trim() || error.message));
          return;
        }
        resolvePromise({ stdout: stdout.trimEnd(), stderr: stderr.trimEnd() });
      },
    );
  });
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { resolveToolPath } from "../../fs/workspace/paths";

export interface GitCommandResult {
  stdout: string;
  stderr: string;
}

/**
 * Resolves the active git working directory at execution time from `ctx.cwd` (falling back
 * to `baseCwd`), optionally scoped to `requestedDir` cleanly via workspace path confinement.
 */
export function resolveGitExecutionCwd(
  ctx: unknown,
  baseCwd: string,
  requestedDir?: unknown,
): string {
  const ctxCwd = (ctx as { cwd?: string } | undefined)?.cwd;
  const effectiveBase = typeof ctxCwd === "string" && ctxCwd.trim() ? ctxCwd.trim() : baseCwd;
  if (typeof requestedDir !== "string" || !requestedDir.trim()) {
    return effectiveBase;
  }
  const resolved = resolveToolPath(effectiveBase, requestedDir);
  if (existsSync(resolved)) {
    try {
      return statSync(resolved).isDirectory() ? resolved : dirname(resolved);
    } catch {
      return resolved;
    }
  }
  return effectiveBase;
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

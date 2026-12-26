/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn } from "node:child_process";
import { buildNonInteractiveProcessEnv, stripAnsi } from "../../../../common/tools/terminal/output/outputDistiller";

export interface ToolchainResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export function runToolchainCommand(
  command: string,
  args: readonly string[],
  cwd: string,
  timeoutMs = 120_000,
  signal?: AbortSignal,
): Promise<ToolchainResult> {
  return new Promise((resolvePromise, rejectPromise) => {
    const startedAt = Date.now();
    const useShell = process.platform === "win32" && !command.endsWith(".exe");
    const child = spawn(command, [...args], {
      cwd,
      shell: useShell,
      windowsHide: true,
      env: buildNonInteractiveProcessEnv(),
    });

    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          child.kill("SIGTERM");
        } catch {
          // Ignore
        }
        rejectPromise(new Error(`${command} timed out after ${timeoutMs}ms`));
      }
    }, timeoutMs);

    const onAbort = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        try {
          child.kill("SIGTERM");
        } catch {
          // Ignore
        }
        rejectPromise(new Error(`${command} aborted`));
      }
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    child.stdout?.on("data", (d: Buffer) => outChunks.push(d));
    child.stderr?.on("data", (d: Buffer) => errChunks.push(d));
    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      rejectPromise(err);
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolvePromise({
        exitCode: code ?? 1,
        stdout: stripAnsi(Buffer.concat(outChunks).toString("utf8")).trimEnd(),
        stderr: stripAnsi(Buffer.concat(errChunks).toString("utf8")).trimEnd(),
        durationMs: Date.now() - startedAt,
      });
    });
  });
}

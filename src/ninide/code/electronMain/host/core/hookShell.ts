/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn, type ChildProcess } from "node:child_process";

export interface HookShellRunRequest {
  command: string;
  stdin: string;
  cwd: string;
  env: Record<string, string>;
  timeoutMs: number;
  signal?: AbortSignal;
}

export interface HookShellRunResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

export interface HookShellRunner {
  run(request: HookShellRunRequest): Promise<HookShellRunResult>;
}

const activeHookProcesses = new Set<ChildProcess>();
const activeHookRuns = new Set<Promise<void>>();

function terminateHookProcess(child: ChildProcess, signal: NodeJS.Signals = "SIGTERM"): void {
  if (child.killed) return;
  if (process.platform !== "win32" && child.pid) {
    try {
      process.kill(-child.pid, signal);
      return;
    } catch {}
  }
  child.kill(signal);
}

export function disposeActiveHookProcesses(): void {
  for (const child of [...activeHookProcesses]) terminateHookProcess(child);
}

export async function drainActiveHookProcesses(timeoutMs = 2_000): Promise<void> {
  disposeActiveHookProcesses();
  const pending = [...activeHookRuns];
  if (pending.length === 0) return;
  await Promise.race([
    Promise.allSettled(pending).then(() => undefined),
    new Promise<void>((resolvePromise) => {
      const timer = setTimeout(resolvePromise, timeoutMs);
      timer.unref?.();
    }),
  ]);
}

function shellCommand(command: string): { file: string; args: string[] } {
  if (process.platform === "win32") {
    return { file: process.env.ComSpec ?? "cmd.exe", args: ["/d", "/s", "/c", command] };
  }
  return { file: process.env.SHELL ?? "/bin/sh", args: ["-lc", command] };
}

export class DefaultHookShellRunner implements HookShellRunner {
  run(request: HookShellRunRequest): Promise<HookShellRunResult> {
    let resolveDrain: (() => void) | undefined;
    const drain = new Promise<void>((resolvePromise) => {
      resolveDrain = resolvePromise;
    });
    activeHookRuns.add(drain);
    return new Promise<HookShellRunResult>((resolvePromise) => {
      const shell = shellCommand(request.command);
      const env = Object.fromEntries(
        Object.entries(process.env).filter(
          ([key, value]) =>
            value !== undefined &&
            !/(?:TOKEN|SECRET|PASSWORD|API_KEY|PRIVATE_KEY|CREDENTIAL)/iu.test(key),
        ),
      ) as Record<string, string>;
      let child: ChildProcess;
      try {
        child = spawn(shell.file, shell.args, {
          cwd: request.cwd,
          env: { ...env, ...request.env },
          detached: process.platform !== "win32",
          stdio: ["pipe", "pipe", "pipe"],
        });
      } catch (error) {
        activeHookRuns.delete(drain);
        resolveDrain?.();
        resolvePromise({ exitCode: null, stdout: "", stderr: String(error) });
        return;
      }
      activeHookProcesses.add(child);
      let stdout = "";
      let stderr = "";
      let settled = false;
      const finish = (exitCode: number | null) => {
        if (settled) return;
        settled = true;
        activeHookProcesses.delete(child);
        activeHookRuns.delete(drain);
        resolveDrain?.();
        resolvePromise({ exitCode, stdout, stderr });
      };
      const timer = setTimeout(() => terminateHookProcess(child), request.timeoutMs);
      timer.unref?.();
      const abort = () => terminateHookProcess(child);
      request.signal?.addEventListener("abort", abort, { once: true });
      child.stdout?.on("data", (chunk) => { stdout += String(chunk); });
      child.stderr?.on("data", (chunk) => { stderr += String(chunk); });
      child.on("error", (error) => {
        stderr += String(error);
        finish(null);
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        request.signal?.removeEventListener("abort", abort);
        finish(code);
      });
      child.stdin?.end(request.stdin);
    });
  }
}

export const defaultHookShellRunner = new DefaultHookShellRunner();

export async function runHookCommand(
  runner: HookShellRunner,
  command: string,
  input: unknown,
  options: { cwd: string; env: Record<string, string>; timeoutMs: number; signal?: AbortSignal; trailingNewline: boolean },
): Promise<{ exitCode?: number; stdout: string; stderr: string }> {
  try {
    const result = await runner.run({
      command,
      cwd: options.cwd,
      env: options.env,
      timeoutMs: options.timeoutMs,
      signal: options.signal,
      stdin: `${JSON.stringify(input)}${options.trailingNewline ? "\n" : ""}`,
    });
    return { exitCode: result.exitCode ?? undefined, stdout: result.stdout, stderr: result.stderr };
  } catch (error) {
    return { stdout: "", stderr: String(error) };
  }
}

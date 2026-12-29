/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createRequire } from "node:module";
import { join } from "node:path";
import { SandboxPolicyService, SandboxRuntime, type SandboxMode } from "../../../sandbox/subprocessSandbox";
import { cleanupWindowsSandboxAcl } from "../../../sandbox/windowsSandbox";
import { getAgentRuntimeConfig } from "../../../agent/agentRuntimeConfig";
import { buildNonInteractiveProcessEnv } from "../../../../common/tools/terminal/output/outputDistiller";

const MAX_BUFFER_CHARS = 65_536;

export interface TerminalEntry {
  id: string;
  title: string;
  cwd: string;
  shell: string;
  pid: number | undefined;
  createdAt: string;
  exited: boolean;
  exitCode: number | null;
  buffer: string;
  write: (data: string) => void;
  kill: () => void;
  onDataListeners?: Set<(data: string) => void>;
  onExitListeners?: Set<(code: number | null) => void>;
}

const sessions = new Map<string, TerminalEntry>();
let seq = 0;

function appendOutput(entry: TerminalEntry, chunk: string): void {
  const next = entry.buffer + chunk;
  entry.buffer = next.length > MAX_BUFFER_CHARS ? next.slice(next.length - MAX_BUFFER_CHARS) : next;
  if (entry.onDataListeners) {
    for (const cb of entry.onDataListeners) {
      try {
        cb(chunk);
      } catch {
        // Ignore subscriber error
      }
    }
  }
}

function notifyExit(entry: TerminalEntry, code: number | null): void {
  entry.exited = true;
  entry.exitCode = code;
  if (entry.onExitListeners) {
    for (const cb of entry.onExitListeners) {
      try {
        cb(code);
      } catch {
        // Ignore subscriber error
      }
    }
  }
}

function killProcessTree(pid: number | undefined, fallbackKill: () => void): void {
  if (pid && process.platform === "win32") {
    try {
      execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
      return;
    } catch {
      // Process may have already exited
    }
  }
  fallbackKill();
}

export function defaultShell(): string {
  if (process.platform === "win32") {
    return process.env.ComSpec || "powershell.exe";
  }
  return process.env.SHELL || "/bin/bash";
}

function tryLoadNodePty(): {
  spawn: (
    file: string,
    args: string[],
    opts: { name?: string; cols?: number; rows?: number; cwd?: string; env?: Record<string, string | undefined> },
  ) => {
    pid: number;
    write: (data: string) => void;
    kill: () => void;
    onData: (cb: (data: string) => void) => void;
    onExit: (cb: (ev: { exitCode: number }) => void) => void;
  };
} | null {
  try {
    const req = createRequire(join(process.cwd(), "package.json"));
    return req("node-pty") as ReturnType<typeof tryLoadNodePty>;
  } catch {
    return null;
  }
}

export function spawnManagedTerminal(opts: {
  cwd: string;
  shell?: string;
  args?: string[];
  title?: string;
  env?: Record<string, string>;
  usePty?: boolean;
  shellExecute?: boolean;
  nonInteractive?: boolean;
  workspaceRoot?: string;
  sandbox?: boolean;
  sandboxMode?: SandboxMode;
}): TerminalEntry {
  seq += 1;
  const id = `pty-${seq}-${Date.now().toString(36)}`;
  const rawShell = opts.shell?.trim() || defaultShell();
  const rawArgs = opts.args ?? [];
  const runtimeCfg = getAgentRuntimeConfig();
  const shouldConfine = opts.sandbox !== false && runtimeCfg.runMode !== "full_access";
  let shell = rawShell;
  let args = rawArgs;
  let shellExecute = Boolean(opts.shellExecute);
  let sandboxEnvPatch: Record<string, string> | undefined;
  let sandboxedWinLauncher = false;

  if (shouldConfine) {
    const useWinCmdEnv = process.platform === "win32" && shellExecute;
    const targetArgv = shellExecute
      ? useWinCmdEnv
        ? [process.env.COMSPEC || "cmd.exe", "/d", "/s", "/c", "%APP_CMD%"]
        : ["/bin/sh", "-c", rawShell]
      : [rawShell, ...rawArgs];
    const wsRoot = opts.workspaceRoot ?? opts.cwd;
    const runtime = new SandboxRuntime(
      new SandboxPolicyService({
        workspaceRoot: wsRoot,
        mode: opts.sandboxMode ?? "workspace-write",
      }),
    );
    const confined = runtime.confine(targetArgv, {
      mode: opts.sandboxMode ?? "workspace-write",
      workspaceRoot: wsRoot,
    });
    shell = confined.argv[0];
    args = confined.argv.slice(1);
    sandboxEnvPatch = useWinCmdEnv
      ? { ...(confined.envPatch ?? {}), APP_CMD: rawShell }
      : confined.envPatch;
    shellExecute = false;
    sandboxedWinLauncher = process.platform === "win32";
  }

  const baseEnv =
    opts.nonInteractive === false
      ? { ...process.env, ...(opts.env ?? {}) }
      : buildNonInteractiveProcessEnv(opts.env);
  const mergedEnv = sandboxEnvPatch ? { ...baseEnv, ...sandboxEnvPatch } : baseEnv;

  const nodePty = opts.usePty !== false && !shellExecute && !sandboxedWinLauncher ? tryLoadNodePty() : null;
  if (nodePty) {
    try {
      const p = nodePty.spawn(shell, args, {
        name: "xterm-256color",
        cols: 120,
        rows: 32,
        cwd: opts.cwd,
        env: mergedEnv,
      });
      const entry: TerminalEntry = {
        id,
        title: opts.title ?? shell,
        cwd: opts.cwd,
        shell,
        pid: p.pid,
        createdAt: new Date().toISOString(),
        exited: false,
        exitCode: null,
        buffer: "",
        write: (data) => p.write(data),
        kill: () => {
          killProcessTree(p.pid, () => {
            try {
              p.kill();
            } catch {
              // Already exited
            }
          });
        },
      };
      p.onData((data) => appendOutput(entry, data));
      p.onExit((ev) => {
        notifyExit(entry, ev.exitCode ?? 0);
      });
      sessions.set(id, entry);
      return entry;
    } catch {
      // Fall back cleanly to child_process pipe when native PTY fails
    }
  }

  const child: ChildProcessWithoutNullStreams = shellExecute
    ? (spawn(shell, {
        cwd: opts.cwd,
        env: mergedEnv,
        shell: true,
        stdio: "pipe",
        windowsHide: true,
      }) as ChildProcessWithoutNullStreams)
    : spawn(shell, args, {
        cwd: opts.cwd,
        env: mergedEnv,
        stdio: "pipe",
        windowsHide: true,
      });

  const entry: TerminalEntry = {
    id,
    title: opts.title ?? shell,
    cwd: opts.cwd,
    shell,
    pid: child.pid,
    createdAt: new Date().toISOString(),
    exited: false,
    exitCode: null,
    buffer: "",
    write: (data) => {
      if (!child.killed && child.stdin.writable) {
        child.stdin.write(data);
      }
    },
    kill: () => {
      killProcessTree(child.pid, () => {
        if (!child.killed) {
          try {
            child.kill("SIGTERM");
          } catch {
            // Ignore kill error
          }
        }
      });
      if (sandboxedWinLauncher) cleanupWindowsSandboxAcl(opts.workspaceRoot ?? opts.cwd);
    },
  };
  child.stdin.on("error", () => {
    // Ignore EPIPE / broken pipe when child exits before write completes
  });
  child.stdout.on("data", (buf: Buffer) => appendOutput(entry, buf.toString("utf8")));
  child.stderr.on("data", (buf: Buffer) => appendOutput(entry, buf.toString("utf8")));
  child.on("close", (code) => {
    notifyExit(entry, code ?? 0);
    if (sandboxedWinLauncher) cleanupWindowsSandboxAcl(opts.workspaceRoot ?? opts.cwd);
  });
  child.on("error", (err) => {
    appendOutput(entry, `\n[process error] ${err.message}\n`);
    notifyExit(entry, 1);
    if (sandboxedWinLauncher) cleanupWindowsSandboxAcl(opts.workspaceRoot ?? opts.cwd);
  });

  sessions.set(id, entry);
  return entry;
}

export function subscribeManagedTerminal(
  id: string,
  onData: (chunk: string) => void,
  onExit: (code: number | null) => void,
): () => void {
  const entry = sessions.get(id);
  if (!entry) return () => undefined;
  entry.onDataListeners ??= new Set();
  entry.onExitListeners ??= new Set();
  entry.onDataListeners.add(onData);
  entry.onExitListeners.add(onExit);
  return () => {
    entry.onDataListeners?.delete(onData);
    entry.onExitListeners?.delete(onExit);
  };
}

export function getManagedTerminal(id: string): TerminalEntry | undefined {
  return sessions.get(id);
}

export function listManagedTerminals(): TerminalEntry[] {
  return [...sessions.values()];
}

export function killManagedTerminal(id: string): boolean {
  const entry = sessions.get(id);
  if (!entry) return false;
  entry.kill();
  sessions.delete(id);
  return true;
}

export function disposeAllManagedTerminals(): void {
  for (const entry of sessions.values()) {
    entry.kill();
  }
  sessions.clear();
}

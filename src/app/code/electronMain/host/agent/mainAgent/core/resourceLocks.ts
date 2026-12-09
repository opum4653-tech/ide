/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from OpenHands (`openhands-sdk/openhands/sdk/agent/resource_locks.py`):
 *  Copyright (c) 2024 All Hands AI — MIT License.
 *--------------------------------------------------------------------------------------------*/

import { isAbsolute, resolve } from "node:path";

const FILE_MUTATION_TOOLS = new Set([
  "edit",
  "edit_file",
  "write",
  "write_file",
  "multiEdit",
  "multi_edit",
  "apply_patch",
  "fsWrite",
  "fsCopy",
  "fsMove",
  "fsDelete",
  "mkdir",
  "sed",
  "astRename",
  "todoList",
]);

const TERMINAL_LOCK_TOOLS = new Set([
  "bash",
  "powershell",
  "pwsh",
  "apply_command",
  "run_terminal_command",
  "execute_command",
  "ptySpawn",
  "ptySend",
  "ptyKill",
  "testRun",
  "buildRun",
  "lintFix",
  "gitCommit",
]);

function normalizeLockPath(cwd: string, rawPath: string): string {
  const trimmed = rawPath.trim();
  const abs = isAbsolute(trimmed) ? resolve(trimmed) : resolve(cwd || ".", trimmed);
  return process.platform === "win32" ? abs.toLowerCase() : abs;
}

function pushPathCandidate(out: Set<string>, cwd: string, candidate: unknown): void {
  if (typeof candidate !== "string" || !candidate.trim()) return;
  out.add(`file:${normalizeLockPath(cwd, candidate)}`);
}

/**
 * Derive deterministic, deadlock-free sorted resource lock keys for a tool call.
 * - File mutations lock each referenced target path individually, allowing disjoint files in parallel.
 * - Terminal/build/git-commit tools serialize per workspace root (`terminal:<cwd>`).
 * - MCP tools serialize per MCP server namespace (`mcp:<server>`).
 * - Read-only inspection tools require no locks ([]).
 */
export function extractResourceLockKeys(
  toolName: string,
  params: unknown,
  cwd: string,
): string[] {
  const input = (params && typeof params === "object" && !Array.isArray(params)
    ? params
    : {}) as Record<string, unknown>;

  if (toolName.startsWith("mcp__")) {
    const secondSep = toolName.indexOf("__", 5);
    const serverName = secondSep > 5 ? toolName.slice(5, secondSep) : toolName.slice(5);
    return [`mcp:${serverName || "default"}`];
  }

  if (TERMINAL_LOCK_TOOLS.has(toolName)) {
    const scopeCwd = typeof input.cwd === "string" && input.cwd.trim() ? input.cwd : cwd;
    return [`terminal:${normalizeLockPath(cwd, scopeCwd || ".")}`];
  }

  if (!FILE_MUTATION_TOOLS.has(toolName)) {
    return [];
  }

  const keys = new Set<string>();
  for (const field of ["path", "file", "filePath", "targetPath", "from", "to", "source", "destination"]) {
    pushPathCandidate(keys, cwd, input[field]);
  }
  if (Array.isArray(input.edits)) {
    for (const edit of input.edits) {
      if (edit && typeof edit === "object") {
        const rec = edit as Record<string, unknown>;
        pushPathCandidate(keys, cwd, rec.path ?? rec.filePath ?? rec.file);
      }
    }
  }
  if (Array.isArray(input.files)) {
    for (const file of input.files) {
      if (typeof file === "string") pushPathCandidate(keys, cwd, file);
      else if (file && typeof file === "object") {
        const rec = file as Record<string, unknown>;
        pushPathCandidate(keys, cwd, rec.path ?? rec.filePath ?? rec.file);
      }
    }
  }

  if (keys.size === 0) {
    keys.add(`tool:${toolName}:${normalizeLockPath(cwd, ".")}`);
  }
  return [...keys].sort();
}

class KeyedAsyncMutex {
  private locked = false;
  private readonly waiters: Array<() => void> = [];

  async acquire(signal?: AbortSignal): Promise<() => void> {
    if (signal?.aborted) {
      throw new Error("Aborted before acquiring resource lock");
    }
    if (!this.locked) {
      this.locked = true;
      return () => this.release();
    }

    await new Promise<void>((resolveWait, rejectWait) => {
      const onAbort = () => {
        const idx = this.waiters.indexOf(grant);
        if (idx >= 0) this.waiters.splice(idx, 1);
        rejectWait(new Error("Aborted while waiting for resource lock"));
      };
      const grant = () => {
        signal?.removeEventListener("abort", onAbort);
        resolveWait();
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      this.waiters.push(grant);
    });

    return () => this.release();
  }

  private release(): void {
    const next = this.waiters.shift();
    if (next) {
      next();
    } else {
      this.locked = false;
    }
  }
}

export class ResourceLockManager {
  private readonly mutexes = new Map<string, KeyedAsyncMutex>();
  private activeCount = 0;

  private getMutex(key: string): KeyedAsyncMutex {
    let m = this.mutexes.get(key);
    if (!m) {
      m = new KeyedAsyncMutex();
      this.mutexes.set(key, m);
    }
    return m;
  }

  async acquireLocks(keys: readonly string[], signal?: AbortSignal): Promise<() => void> {
    const ordered = [...new Set(keys)].sort();
    const releases: Array<() => void> = [];
    try {
      for (const key of ordered) {
        const rel = await this.getMutex(key).acquire(signal);
        releases.push(rel);
      }
      this.activeCount += releases.length;
    } catch (err) {
      for (let i = releases.length - 1; i >= 0; i -= 1) {
        releases[i]?.();
      }
      throw err;
    }

    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.activeCount = Math.max(0, this.activeCount - releases.length);
      for (let i = releases.length - 1; i >= 0; i -= 1) {
        releases[i]?.();
      }
    };
  }

  async withLocks<T>(keys: readonly string[], fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (keys.length === 0) return fn();
    const release = await this.acquireLocks(keys, signal);
    try {
      return await fn();
    } finally {
      release();
    }
  }

  async withToolLocks<T>(
    toolName: string,
    params: unknown,
    cwd: string,
    fn: () => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    const keys = extractResourceLockKeys(toolName, params, cwd);
    return this.withLocks(keys, fn, signal);
  }

  get heldLockCount(): number {
    return this.activeCount;
  }
}

const sharedLockManager = new ResourceLockManager();

export function getSharedResourceLockManager(): ResourceLockManager {
  return sharedLockManager;
}

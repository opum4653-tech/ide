/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from "node:child_process";
import { readdir, stat } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { promisify } from "node:util";
import { getAgentRuntimeConfig } from "../../../../main/src/core/agentRuntimeConfig";

const execFileAsync = promisify(execFile);

export interface ManagedWorktreeEntry {
  path: string;
  branch: string;
  head: string;
  sizeBytes: number;
  mtimeMs: number;
  dirty: boolean;
  isMain: boolean;
  isAppManaged: boolean;
}

export interface ManagedWorktreesSummary {
  cwd: string;
  entries: ManagedWorktreeEntry[];
  totalSizeBytes: number;
  managedCount: number;
}

async function computeDirectoryBytes(root: string, depth = 0): Promise<number> {
  if (depth > 8) return 0;
  let total = 0;
  try {
    const dirents = await readdir(root, { withFileTypes: true });
    for (const d of dirents) {
      if (d.name === ".git" && depth === 0) continue;
      const full = join(root, d.name);
      if (d.isSymbolicLink()) continue;
      if (d.isDirectory()) {
        total += await computeDirectoryBytes(full, depth + 1);
      } else if (d.isFile()) {
        const info = await stat(full).catch(() => null);
        if (info) total += info.size;
      }
    }
  } catch {
    // ignore unreadable directory entries
  }
  return total;
}

function isManagedWorktreePath(wtPath: string, branch: string): boolean {
  const norm = wtPath.replace(/\\/g, "/").toLowerCase();
  const base = basename(norm);
  return norm.includes("/.app/worktrees/") ||
    norm.includes("/.git/worktrees/") ||
    base.startsWith("app-") ||
    base.startsWith("swarm-") ||
    branch.startsWith("app/") ||
    branch.startsWith("swarm/");
}

export async function listManagedWorktrees(cwd: string): Promise<ManagedWorktreesSummary> {
  const resolvedCwd = resolve(cwd);
  try {
    const { stdout } = await execFileAsync("git", ["worktree", "list", "--porcelain"], {
      cwd: resolvedCwd,
      timeout: 15_000,
      windowsHide: true,
    });
    const blocks = stdout.trim().split(/\r?\n\r?\n/u).filter(Boolean);
    const entries: ManagedWorktreeEntry[] = [];
    for (let i = 0; i < blocks.length; i++) {
      const lines = blocks[i].split(/\r?\n/u);
      let wtPath = "";
      let head = "";
      let branch = "(detached)";
      for (const line of lines) {
        if (line.startsWith("worktree ")) wtPath = line.slice(9).trim();
        else if (line.startsWith("HEAD ")) head = line.slice(5).trim();
        else if (line.startsWith("branch ")) branch = line.slice(7).replace(/^refs\/heads\//u, "").trim();
      }
      if (!wtPath) continue;
      const info = await stat(wtPath).catch(() => null);
      if (!info) continue;
      const sizeBytes = await computeDirectoryBytes(wtPath);
      let dirty = false;
      try {
        const statusOut = await execFileAsync("git", ["status", "--porcelain"], {
          cwd: wtPath,
          timeout: 10_000,
          windowsHide: true,
        });
        dirty = statusOut.stdout.trim().length > 0;
      } catch {
        dirty = true;
      }
      const isMain = i === 0 || resolve(wtPath) === resolvedCwd;
      entries.push({
        path: wtPath,
        branch,
        head: head.slice(0, 8),
        sizeBytes,
        mtimeMs: info.mtimeMs,
        dirty,
        isMain,
        isAppManaged: !isMain && isManagedWorktreePath(wtPath, branch),
      });
    }
    const managed = entries.filter((entry) => !entry.isMain);
    const totalSizeBytes = managed.reduce((sum, item) => sum + item.sizeBytes, 0);
    return {
      cwd: resolvedCwd,
      entries: entries.sort((a, b) => Number(a.isMain) - Number(b.isMain) || b.mtimeMs - a.mtimeMs),
      totalSizeBytes,
      managedCount: managed.length,
    };
  } catch {
    return { cwd: resolvedCwd, entries: [], totalSizeBytes: 0, managedCount: 0 };
  }
}

export async function removeWorktreeAtPath(cwd: string, wtPath: string, force = false): Promise<{ removed: boolean; error?: string }> {
  const args = ["worktree", "remove", ...(force ? ["--force"] : []), resolve(wtPath)];
  try {
    await execFileAsync("git", args, {
      cwd: resolve(cwd),
      timeout: 20_000,
      windowsHide: true,
    });
    return { removed: true };
  } catch (error) {
    return { removed: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function pruneWorktreesByPolicy(
  cwd: string,
  overrides?: { maxWorktrees?: number; maxWorktreeSizeGb?: number },
): Promise<{ prunedPaths: string[]; skippedDirtyCount: number; summary: ManagedWorktreesSummary }> {
  const cfg = getAgentRuntimeConfig();
  const maxCount = overrides?.maxWorktrees ?? cfg.maxWorktrees;
  const maxBytes = (overrides?.maxWorktreeSizeGb ?? cfg.maxWorktreeSizeGb) * 1024 * 1024 * 1024;
  const current = await listManagedWorktrees(cwd);

  const candidates = current.entries
    .filter((item) => !item.isMain)
    .sort((a, b) => a.mtimeMs - b.mtimeMs);

  let remainingCount = candidates.length;
  let remainingBytes = current.totalSizeBytes;
  const prunedPaths: string[] = [];
  let skippedDirtyCount = 0;

  for (const item of candidates) {
    const overCount = maxCount > 0 && remainingCount > maxCount;
    const overSize = maxBytes > 0 && remainingBytes > maxBytes;
    if (!overCount && !overSize) break;
    if (item.dirty) {
      skippedDirtyCount += 1;
      continue;
    }
    const res = await removeWorktreeAtPath(cwd, item.path, false);
    if (res.removed) {
      prunedPaths.push(item.path);
      remainingCount -= 1;
      remainingBytes = Math.max(0, remainingBytes - item.sizeBytes);
    }
  }

  return {
    prunedPaths,
    skippedDirtyCount,
    summary: await listManagedWorktrees(cwd),
  };
}

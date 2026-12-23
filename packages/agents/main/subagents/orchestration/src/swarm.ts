/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { product } from "@app/product";
import { getAgentRuntimeConfig } from "../../../src/core/agentRuntimeConfig";
import { runGitCommand } from "../../../../tools/src/git/core/exec";
import { pruneWorktreesByPolicy } from "../../../../tools/src/git/branch/worktrees";
import { isWithinRoot, resolveActiveCwd } from "../../../../tools/src/fs/workspace/paths";
import { runToolchainCommand } from "../../../../tools/src/toolchain/build/exec";
import { registerGuardedTool } from "../../../../tools/src/common/toolSafety";

export interface WorktreeWorkerTask {
  name: string;
  verifyCmd?: string;
}

export interface WorktreeWorkerResult {
  name: string;
  branch: string;
  worktreePath: string;
  ok: boolean;
  exitCode?: number;
  changedFiles: string[];
  summary: string;
}

function safeBranchSegment(raw: string): string {
  return basename(raw).replace(/[^a-zA-Z0-9]/g, "") || `worker${Date.now().toString(36)}`;
}

function splitVerifyCommand(raw: string): { cmd: string; args: string[] } {
  const parts: string[] = [];
  const tokenRe = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(raw)) !== null) {
    parts.push(m[1] ?? m[2] ?? m[3] ?? "");
  }
  const [cmd = "", ...args] = parts;
  return { cmd, args };
}

const MAX_WORKTREE_CONCURRENCY = 4;

async function runSingleWorktreeWorker(
  baseCwd: string,
  worktreeBase: string,
  worker: WorktreeWorkerTask,
  index: number,
  cleanup: boolean,
  withGitLock: <T>(fn: () => Promise<T>) => Promise<T>,
): Promise<WorktreeWorkerResult> {
  const seg = safeBranchSegment(worker.name);
  const stamp = `${Date.now().toString(36)}-${index}`;
  const cfg = getAgentRuntimeConfig();
  const branchPrefix = cfg.branchPrefix?.trim().replace(/\s+/g, "") || "app-swarm/";
  const branch = `${branchPrefix.endsWith("/") ? branchPrefix : `${branchPrefix}/`}${seg}-${stamp}`;
  const worktreePath = resolve(worktreeBase, `${seg}-${stamp}`);
  if (!isWithinRoot(worktreeBase, worktreePath)) {
    throw new Error(`Resolved worktree path escapes worktreeBase: ${worktreePath}`);
  }
  try {
    await withGitLock(() => runGitCommand(["worktree", "add", "-b", branch, "--", worktreePath, "HEAD"], baseCwd));
    let ok = true;
    let exitCode = 0;
    let summary = `Isolated worktree ready on branch ${branch}`;

    if (worker.verifyCmd?.trim()) {
      const { cmd, args } = splitVerifyCommand(worker.verifyCmd.trim());
      if (!cmd) throw new Error("Empty verifyCmd");
      const res = await runToolchainCommand(cmd, args, worktreePath, 120_000);
      exitCode = res.exitCode;
      ok = res.exitCode === 0;
      summary = `${worker.verifyCmd} -> exit ${res.exitCode}`;
    }

    const statusOut = await runGitCommand(["status", "--porcelain"], worktreePath).catch(() => ({ stdout: "" }));
    const changedFiles = statusOut.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    return { name: worker.name, branch, worktreePath, ok, exitCode, changedFiles, summary };
  } catch (err) {
    return {
      name: worker.name,
      branch,
      worktreePath,
      ok: false,
      changedFiles: [],
      summary: err instanceof Error ? err.message : String(err),
    };
  } finally {
    if (cleanup) {
      await withGitLock(async () => {
        if (existsSync(worktreePath)) {
          await runGitCommand(["worktree", "remove", "--force", "--", worktreePath], baseCwd).catch(() => undefined);
          // Retry brief Win32 cleanup if file handles just closed
          if (existsSync(worktreePath)) {
            await new Promise((r) => setTimeout(r, 80));
            await rm(worktreePath, { recursive: true, force: true }).catch(() => undefined);
          }
        }
        await runGitCommand(["worktree", "prune"], baseCwd).catch(() => undefined);
        await runGitCommand(["branch", "-D", "--", branch], baseCwd).catch(() => undefined);
      });
    }
  }
}

export interface MergeGateConflict {
  branch: string;
  files: string[];
  reason: string;
}

export interface MergeGateResult {
  ok: boolean;
  dryRun: boolean;
  mergedBranches: string[];
  conflicts: MergeGateConflict[];
  verifySummary?: string;
}

export async function verifyAndMergeWorktreeBranches(
  baseCwd: string,
  branches: readonly string[],
  options: { dryRun?: boolean; verifyCmd?: string; deleteBranchesOnMerge?: boolean } = {},
): Promise<MergeGateResult> {
  const dryRun = Boolean(options.dryRun);
  const cleanBranches = branches.map((b) => b.trim()).filter(Boolean);
  if (cleanBranches.length === 0) {
    return { ok: true, dryRun, mergedBranches: [], conflicts: [] };
  }

  // Ensure working tree is clean before evaluating merges
  const dirtyCheck = await runGitCommand(["status", "--porcelain"], baseCwd).catch(() => ({ stdout: "", exitCode: 1 }));
  if (!dryRun && dirtyCheck.stdout.trim().length > 0) {
    return {
      ok: false,
      dryRun,
      mergedBranches: [],
      conflicts: [
        {
          branch: "HEAD",
          files: dirtyCheck.stdout.trim().split(/\r?\n/).map((l) => l.slice(3).trim()).filter(Boolean),
          reason: "Target workspace has uncommitted changes; commit or stash before merging swarm branches.",
        },
      ],
    };
  }

  const touchedByBranch = new Map<string, string[]>();
  const conflicts: MergeGateConflict[] = [];

  for (const branch of cleanBranches) {
    const diffOut = await runGitCommand(["diff", "--name-only", `HEAD...${branch}`], baseCwd).catch(() => ({ stdout: "", stderr: "" }));
    const changedFiles = diffOut.stdout.trim().split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    touchedByBranch.set(branch, changedFiles);

    // Non-destructive git merge-tree dry-run check when supported by Git >=2.38
    try {
      await runGitCommand(["merge-tree", "--write-tree", "HEAD", branch], baseCwd);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/unknown option|usage: git merge-tree/i.test(msg)) {
        const conflictFiles = msg
          .split(/\r?\n/)
          .filter((l) => l.includes("CONFLICT"))
          .map((l) => l.trim());
        conflicts.push({
          branch,
          files: conflictFiles.length > 0 ? conflictFiles : changedFiles,
          reason: `Git merge-tree conflict detected for branch '${branch}'.`,
        });
      }
    }
  }

  // Detect overlapping modified files across multiple branches
  const ownersByFile = new Map<string, string[]>();
  for (const [branch, files] of touchedByBranch) {
    for (const f of files) {
      const owners = ownersByFile.get(f) ?? [];
      owners.push(branch);
      ownersByFile.set(f, owners);
    }
  }
  const overlappingFiles = [...ownersByFile.entries()].filter(([, owners]) => owners.length > 1);
  if (overlappingFiles.length > 0 && conflicts.length === 0) {
    conflicts.push({
      branch: overlappingFiles.flatMap(([, owners]) => owners).join(", "),
      files: overlappingFiles.map(([f]) => f),
      reason: "Multiple swarm branches modified the same file(s); manual resolution required before merge.",
    });
  }

  if (conflicts.length > 0 || dryRun) {
    return {
      ok: conflicts.length === 0,
      dryRun,
      mergedBranches: [],
      conflicts,
    };
  }

  const mergedBranches: string[] = [];
  for (const branch of cleanBranches) {
    try {
      await runGitCommand(["merge", "--no-edit", "--", branch], baseCwd);
    } catch (err) {
      await runGitCommand(["merge", "--abort"], baseCwd).catch(() => undefined);
      return {
        ok: false,
        dryRun: false,
        mergedBranches,
        conflicts: [
          {
            branch,
            files: touchedByBranch.get(branch) ?? [],
            reason: err instanceof Error ? err.message : `Failed to merge '${branch}'.`,
          },
        ],
      };
    }
    mergedBranches.push(branch);
    if (options.deleteBranchesOnMerge) {
      await runGitCommand(["branch", "-d", "--", branch], baseCwd).catch(() => undefined);
    }
  }

  let verifySummary: string | undefined;
  let verifyOk = true;
  if (options.verifyCmd?.trim()) {
    const { cmd, args } = splitVerifyCommand(options.verifyCmd.trim());
    if (cmd) {
      const res = await runToolchainCommand(cmd, args, baseCwd, 120_000);
      verifyOk = res.exitCode === 0;
      verifySummary = `${res.stdout}\n${res.stderr}`.trim().slice(0, 4000);
    }
  }

  return {
    ok: verifyOk,
    dryRun: false,
    mergedBranches,
    conflicts: [],
    ...(verifySummary !== undefined ? { verifySummary } : {}),
  };
}

export async function runIsolatedWorktreeWorkers(
  baseCwd: string,
  workers: readonly WorktreeWorkerTask[],
  cleanup = false,
): Promise<WorktreeWorkerResult[]> {
  const worktreeBase = resolve(baseCwd, product.dataFolderName, "worktrees");
  await mkdir(worktreeBase, { recursive: true });
  const results = new Array<WorktreeWorkerResult>(workers.length);

  let gitChain = Promise.resolve();
  const withGitLock = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = gitChain.then(fn, fn);
    gitChain = next.then(() => undefined, () => undefined);
    return next;
  };

  let cursor = 0;
  const maxConcurrent = Math.max(1, Math.min(8, getAgentRuntimeConfig().maxSubagentConcurrency || MAX_WORKTREE_CONCURRENCY));
  const poolCount = Math.min(maxConcurrent, Math.max(1, workers.length));
  await Promise.all(
    Array.from({ length: poolCount }, async () => {
      while (cursor < workers.length) {
        const myIndex = cursor;
        cursor += 1;
        const worker = workers[myIndex]!;
        results[myIndex] = await runSingleWorktreeWorker(baseCwd, worktreeBase, worker, myIndex, cleanup, withGitLock);
      }
    }),
  );
  if (getAgentRuntimeConfig().autoPruneWorktrees) {
    await pruneWorktreesByPolicy(baseCwd).catch(() => undefined);
  }
  return results;
}

export function registerWorktreeSwarmTools(pi: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(pi, {
    name: "swarmWorktree",
    label: "Run isolated git worktree workers",
    description:
      "Provision isolated git worktree checkouts for parallel swarm workers, optionally run verification commands inside each worktree, and return per-worker git diff status.",
    access: "exec",
    parameters: {
      type: "object",
      properties: {
        workers: {
          type: "array",
          description: "Worker slices ({ name, verifyCmd? })",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              verifyCmd: { type: "string" },
            },
            required: ["name"],
          },
        },
        cleanup: { type: "boolean", description: "Remove worktrees immediately after verification (default false)" },
      },
      required: ["workers"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const rawWorkers = Array.isArray(params.workers) ? (params.workers as WorktreeWorkerTask[]) : [];
      if (rawWorkers.length === 0) throw new Error("At least one worker entry is required.");
      const cleanup = Boolean(params.cleanup);
      const results = await runIsolatedWorktreeWorkers(activeCwd, rawWorkers, cleanup);
      const allOk = results.every((r) => r.ok);
      return {
        content: [{ type: "text", text: JSON.stringify({ ok: allOk, workers: results }, null, 2) }],
        details: { ok: allOk, count: results.length, workers: results },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "swarmMerge",
    label: "Conflict check and merge swarm branches",
    description:
      "Run a pre-merge conflict resolution check across parallel swarm worker branches, optionally merge clean branches sequentially, and run final workspace verification.",
    access: "exec",
    parameters: {
      type: "object",
      properties: {
        branches: { type: "array", items: { type: "string" }, description: "Swarm branch names to verify & merge" },
        dryRun: { type: "boolean", description: "Only check conflicts without modifying HEAD (default false)" },
        verifyCmd: { type: "string", description: "Optional post-merge verification command" },
        deleteBranchesOnMerge: { type: "boolean" },
      },
      required: ["branches"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const branches = Array.isArray(params.branches) ? params.branches.map(String) : [];
      const result = await verifyAndMergeWorktreeBranches(activeCwd, branches, {
        dryRun: Boolean(params.dryRun),
        verifyCmd: typeof params.verifyCmd === "string" ? params.verifyCmd : undefined,
        deleteBranchesOnMerge: Boolean(params.deleteBranchesOnMerge),
      });
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        details: { ok: result.ok, result },
      };
    },
  });
}

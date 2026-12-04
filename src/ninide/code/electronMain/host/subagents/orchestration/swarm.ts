/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { getAgentRuntimeConfig } from "../../hostModules/core/agentRuntimeConfig";
import { runGitCommand } from "../../extensions/git/exec";
import { runToolchainCommand } from "../../extensions/toolchain/exec";
import { registerGuardedTool } from "../../extensions/toolSafety";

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
  const branch = `ninide-swarm/${seg}-${stamp}`;
  const worktreePath = resolve(worktreeBase, `${seg}-${stamp}`);
  if (!worktreePath.startsWith(resolve(worktreeBase))) {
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
          await rm(worktreePath, { recursive: true, force: true }).catch(() => undefined);
        }
        await runGitCommand(["worktree", "prune"], baseCwd).catch(() => undefined);
        await runGitCommand(["branch", "-D", "--", branch], baseCwd).catch(() => undefined);
      });
    }
  }
}

export async function runIsolatedWorktreeWorkers(
  baseCwd: string,
  workers: readonly WorktreeWorkerTask[],
  cleanup = false,
): Promise<WorktreeWorkerResult[]> {
  const worktreeBase = resolve(baseCwd, ".ninide", "worktrees");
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
    execute: async (_id, params) => {
      const rawWorkers = Array.isArray(params.workers) ? (params.workers as WorktreeWorkerTask[]) : [];
      if (rawWorkers.length === 0) throw new Error("At least one worker entry is required.");
      const cleanup = Boolean(params.cleanup);
      const results = await runIsolatedWorktreeWorkers(baseCwd, rawWorkers, cleanup);
      const allOk = results.every((r) => r.ok);
      return {
        content: [{ type: "text", text: JSON.stringify({ ok: allOk, workers: results }, null, 2) }],
        details: { ok: allOk, count: results.length, workers: results },
      };
    },
  });
}

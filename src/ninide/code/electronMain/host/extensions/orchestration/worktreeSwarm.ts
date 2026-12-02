/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { runGitCommand } from "../git/exec";
import { runToolchainCommand } from "../toolchain/exec";
import { registerGuardedTool } from "../toolSafety";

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

export async function runIsolatedWorktreeWorkers(
  baseCwd: string,
  workers: readonly WorktreeWorkerTask[],
  cleanup = false,
): Promise<WorktreeWorkerResult[]> {
  const worktreeBase = resolve(baseCwd, ".ninide", "worktrees");
  await mkdir(worktreeBase, { recursive: true });
  const results: WorktreeWorkerResult[] = [];

  for (const worker of workers) {
    const seg = safeBranchSegment(worker.name);
    const branch = `ninide-swarm/${seg}-${Date.now().toString(36)}`;
    const worktreePath = join(worktreeBase, `${seg}-${Date.now().toString(36)}`);
    try {
      await runGitCommand(["worktree", "add", "-b", branch, worktreePath, "HEAD"], baseCwd);
      let ok = true;
      let exitCode = 0;
      let summary = `Isolated worktree ready on branch ${branch}`;

      if (worker.verifyCmd?.trim()) {
        const res = await runToolchainCommand(worker.verifyCmd, [], worktreePath, 120_000);
        exitCode = res.exitCode;
        ok = res.exitCode === 0;
        summary = `${worker.verifyCmd} -> exit ${res.exitCode}`;
      }

      const statusOut = await runGitCommand(["status", "--porcelain"], worktreePath).catch(() => ({ stdout: "" }));
      const changedFiles = statusOut.stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);

      results.push({ name: worker.name, branch, worktreePath, ok, exitCode, changedFiles, summary });
    } catch (err) {
      results.push({
        name: worker.name,
        branch,
        worktreePath,
        ok: false,
        changedFiles: [],
        summary: err instanceof Error ? err.message : String(err),
      });
    } finally {
      if (cleanup && existsSync(worktreePath)) {
        await runGitCommand(["worktree", "remove", "--force", worktreePath], baseCwd).catch(() => undefined);
        await rm(worktreePath, { recursive: true, force: true }).catch(() => undefined);
      }
    }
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

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { getNativeIndexer } from "../../../context/nativeIndexer";
import { defaultAgentWorkspaceDir } from "../../../host/core/hostPaths";
import { resolveGitExecutionCwd, runGitCommand } from "./exec";
import { registerGuardedTool } from "../../common/toolSafety";

export interface GitToolsConfig {
  cwd?: string;
  timeoutMs?: number;
}

export default function appGitTools(config: GitToolsConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? defaultAgentWorkspaceDir());
  const timeoutMs = config.timeoutMs ?? 15000;

  return (ninsorAgent: ExtensionAPI) => {
    registerGuardedTool(ninsorAgent, {
      name: "git_status",
      label: "Git status",
      description:
        "Check repository working tree status, current branch, tracked modified files, and untracked changes.",
      access: "readonly",
      executionMode: "parallel",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Optional relative subpath or directory to check" },
          cwd: { type: "string", description: "Optional repository directory within workspace" },
        },
      },
      execute: async (_toolCallId, params, _signal, _onUpdate, ctx) => {
        const execCwd = resolveGitExecutionCwd(ctx, baseCwd, params.cwd);
        const targetPath = typeof params.path === "string" && params.path.trim() ? params.path : ".";
        if (targetPath === ".") {
          const native = getNativeIndexer();
          if (native) {
            try {
              const summary = await native.gitStatusSummary(execCwd);
              if (!summary.dirty) {
                const header = `## ${summary.branch}`;
                return {
                  content: [{ type: "text" as const, text: header }],
                  details: { ok: true, output: header, engine: "gix" },
                };
              }
            } catch {
              // Fall back cleanly to git CLI
            }
          }
        }
        const { stdout } = await runGitCommand(["status", "--porcelain=v1", "-b", "--", targetPath], execCwd, timeoutMs);
        return {
          content: [{ type: "text" as const, text: stdout || "Working tree clean (no changes)." }],
          details: { ok: true, output: stdout },
        };
      },
    });

    registerGuardedTool(ninsorAgent, {
      name: "git_diff",
      label: "Git diff",
      description: "Inspect unstaged or staged git diffs for code changes and verification.",
      access: "readonly",
      executionMode: "parallel",
      parameters: {
        type: "object",
        properties: {
          staged: { type: "boolean", description: "If true, view staged (--cached) diffs" },
          path: { type: "string", description: "Optional path or filename to limit the diff to" },
          cwd: { type: "string", description: "Optional repository directory within workspace" },
        },
      },
      execute: async (_toolCallId, params, _signal, _onUpdate, ctx) => {
        const execCwd = resolveGitExecutionCwd(ctx, baseCwd, params.cwd);
        const args = ["diff"];
        if (params.staged) {
          args.push("--cached");
        }
        if (params.path) {
          args.push("--", String(params.path));
        }
        const { stdout } = await runGitCommand(args, execCwd, timeoutMs);
        const text = stdout || "(no diff found)";
        const truncated = text.length > 20000;
        const displayText = truncated
          ? text.slice(0, 20000) + `\n\n... [Diff truncated: ${text.length - 20000} additional characters]`
          : text;
        return {
          content: [{ type: "text" as const, text: displayText }],
          details: { ok: true, length: text.length, truncated },
        };
      },
    });

    registerGuardedTool(ninsorAgent, {
      name: "git_log",
      label: "Git log",
      description: "Retrieve recent git commits, authors, hashes, and commit messages.",
      access: "readonly",
      executionMode: "parallel",
      parameters: {
        type: "object",
        properties: {
          limit: { type: "number", description: "Number of commits to return (default: 10, max: 50)" },
          path: { type: "string", description: "Optional file path to trace history for" },
          cwd: { type: "string", description: "Optional repository directory within workspace" },
        },
      },
      execute: async (_toolCallId, params, _signal, _onUpdate, ctx) => {
        const execCwd = resolveGitExecutionCwd(ctx, baseCwd, params.cwd);
        const rawLimit = Number(params.limit ?? 10);
        const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(50, Math.floor(rawLimit))) : 10;
        const args = ["log", `-${limit}`, "--oneline", "--decorate"];
        if (params.path) {
          args.push("--", String(params.path));
        }
        const { stdout } = await runGitCommand(args, execCwd, timeoutMs);
        return {
          content: [{ type: "text" as const, text: stdout || "(no commits found)" }],
          details: { ok: true, count: stdout ? stdout.split("\n").length : 0 },
        };
      },
    });
  };
}

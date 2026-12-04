/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../hostModules/core/hostPaths";

export interface GitToolsConfig {
  cwd?: string;
  timeoutMs?: number;
}

function runGit(args: string[], cwd: string, timeoutMs = 15000): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolvePromise, rejectPromise) => {
    execFile("git", args, { cwd, timeout: timeoutMs, maxBuffer: 10 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        rejectPromise(new Error(stderr.trim() || error.message));
      } else {
        resolvePromise({ stdout: stdout.trim(), stderr: stderr.trim() });
      }
    });
  });
}

export default function ninIDEGitTools(config: GitToolsConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? defaultAgentWorkspaceDir());
  const timeoutMs = config.timeoutMs ?? 15000;

  return (pi: ExtensionAPI) => {
    const api = pi as unknown as {
      registerTool?: (def: unknown) => void;
    };
    if (typeof api.registerTool !== "function") return;

    // Tool 1: git_status
    api.registerTool({
      name: "git_status",
      label: "Git status",
      description:
        "Check repository working tree status, current branch, tracked modified files, and untracked changes.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Optional relative subpath or directory to check" },
        },
      },
      execute: async (_toolCallId: string, params: unknown) => {
        const input = (params ?? {}) as { path?: unknown };
        const targetPath = input.path ? String(input.path) : ".";
        try {
          const { stdout } = await runGit(["status", "--porcelain=v1", "-b", targetPath], baseCwd, timeoutMs);
          return {
            content: [{ type: "text" as const, text: stdout || "Working tree clean (no changes)." }],
            details: { ok: true, output: stdout },
          };
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          return {
            content: [{ type: "text" as const, text: `git_status error: ${message}` }],
            details: { ok: false, error: message },
          };
        }
      },
    });

    // Tool 2: git_diff
    api.registerTool({
      name: "git_diff",
      label: "Git diff",
      description: "Inspect unstaged or staged git diffs for code changes and verification.",
      parameters: {
        type: "object",
        properties: {
          staged: { type: "boolean", description: "If true, view staged (--cached) diffs" },
          path: { type: "string", description: "Optional path or filename to limit the diff to" },
        },
      },
      execute: async (_toolCallId: string, params: unknown) => {
        const input = (params ?? {}) as { staged?: unknown; path?: unknown };
        const args = ["diff"];
        if (input.staged) {
          args.push("--cached");
        }
        if (input.path) {
          args.push("--", String(input.path));
        }

        try {
          const { stdout } = await runGit(args, baseCwd, timeoutMs);
          const text = stdout || "(no diff found)";
          const truncated = text.length > 20000;
          const displayText = truncated
            ? text.slice(0, 20000) + `\n\n... [Diff truncated: ${text.length - 20000} additional characters]`
            : text;

          return {
            content: [{ type: "text" as const, text: displayText }],
            details: { ok: true, length: text.length, truncated },
          };
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          return {
            content: [{ type: "text" as const, text: `git_diff error: ${message}` }],
            details: { ok: false, error: message },
          };
        }
      },
    });

    // Tool 3: git_log
    api.registerTool({
      name: "git_log",
      label: "Git log",
      description: "Retrieve recent git commits, authors, hashes, and commit messages.",
      parameters: {
        type: "object",
        properties: {
          limit: { type: "number", description: "Number of commits to return (default: 10, max: 50)" },
          path: { type: "string", description: "Optional file path to trace history for" },
        },
      },
      execute: async (_toolCallId: string, params: unknown) => {
        const input = (params ?? {}) as { limit?: unknown; path?: unknown };
        const limit = Math.max(1, Math.min(50, Number(input.limit ?? 10)));
        const args = ["log", `-${limit}`, "--oneline", "--decorate"];
        if (input.path) {
          args.push("--", String(input.path));
        }

        try {
          const { stdout } = await runGit(args, baseCwd, timeoutMs);
          return {
            content: [{ type: "text" as const, text: stdout || "(no commits found)" }],
            details: { ok: true, count: stdout ? stdout.split("\n").length : 0 },
          };
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          return {
            content: [{ type: "text" as const, text: `git_log error: ${message}` }],
            details: { ok: false, error: message },
          };
        }
      },
    });
  };
}

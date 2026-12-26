/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readFile } from "node:fs/promises";
import { resolveToolPath } from "../../fs/workspace/paths";
import { registerGuardedTool } from "../../common/toolSafety";
import { resolveGitExecutionCwd, runGitCommand } from "./exec";

export function registerGitHistoryTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "gitBlame",
    label: "Git blame lines",
    description: "Inspect commit hash, author, date, and source line attribution for a file or line range.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "File path to blame" },
        startLine: { type: "number", description: "Optional 1-based start line" },
        endLine: { type: "number", description: "Optional 1-based end line" },
        cwd: { type: "string", description: "Optional repository directory within workspace" },
      },
      required: ["path"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const execCwd = resolveGitExecutionCwd(ctx, baseCwd, params.cwd);
      const target = String(params.path).trim();
      const args = ["blame", "--date=short"];
      if (typeof params.startLine === "number" && typeof params.endLine === "number") {
        args.push("-L", `${Math.max(1, params.startLine)},${Math.max(1, params.endLine)}`);
      }
      args.push("--", target);
      const { stdout } = await runGitCommand(args, execCwd);
      return {
        content: [{ type: "text", text: stdout || "(no blame output)" }],
        details: { ok: true, path: target },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "gitSearch",
    label: "Search git history",
    description: "Search git commit messages (-grep) or historical code additions/removals (pickaxe -S).",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        messageQuery: { type: "string", description: "Match commit messages (--grep)" },
        codeQuery: { type: "string", description: "Match code diff occurrences (-S)" },
        author: { type: "string", description: "Optional author filter" },
        limit: { type: "number", description: "Max commits (default 20)" },
        cwd: { type: "string", description: "Optional repository directory within workspace" },
      },
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const execCwd = resolveGitExecutionCwd(ctx, baseCwd, params.cwd);
      const limit = Math.max(1, Math.min(100, Number(params.limit ?? 20)));
      const args = ["log", `-${limit}`, "--oneline", "--decorate"];
      if (params.messageQuery) args.push(`--grep=${String(params.messageQuery)}`, "-i");
      if (params.codeQuery) args.push("-S", String(params.codeQuery));
      if (params.author) args.push(`--author=${String(params.author)}`);
      const { stdout } = await runGitCommand(args, execCwd);
      return {
        content: [{ type: "text", text: stdout || "(no matching commits found)" }],
        details: { ok: true, count: stdout ? stdout.split("\n").length : 0 },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "gitConflicts",
    label: "List merge conflicts",
          description: "Detect unmerged files and locate <<<<<<< / ======= / >>>>>>> conflict marker ranges.",
      access: "readonly",
      parameters: {
        type: "object",
        properties: {
          cwd: { type: "string", description: "Optional repository directory within workspace" },
        },
      },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const execCwd = resolveGitExecutionCwd(ctx, baseCwd, params.cwd);
      const { stdout } = await runGitCommand(["diff", "--name-only", "--diff-filter=U"], execCwd);
      const files = stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      if (files.length === 0) {
        return {
          content: [{ type: "text", text: "No unresolved merge conflicts found." }],
          details: { ok: true, count: 0, conflicts: [] },
        };
      }
      const conflicts: Array<{ file: string; lines: number[] }> = [];
      for (const rel of files) {
        const text = await readFile(resolveToolPath(execCwd, rel), "utf8").catch(() => "");
        const lines: number[] = [];
        text.split(/\r?\n/).forEach((line, idx) => {
          if (line.startsWith("<<<<<<<") || line.startsWith("=======") || line.startsWith(">>>>>>>")) {
            lines.push(idx + 1);
          }
        });
        conflicts.push({ file: rel, lines });
      }
      return {
        content: [{ type: "text", text: JSON.stringify(conflicts, null, 2) }],
        details: { ok: true, count: conflicts.length, conflicts },
      };
    },
  });
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { resolveToolPath } from "../fs/paths";
import { registerGuardedTool } from "../toolSafety";
import { runGitCommand } from "./exec";

export function registerGitBranchTools(pi: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(pi, {
    name: "gitBranches",
    label: "List git branches",
    description: "List local and remote git branches, active HEAD, upstream tracking, and ahead/behind counts.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        includeRemote: { type: "boolean", description: "Include remote-tracking branches (default true)" },
      },
    },
    execute: async (_id, params) => {
      const includeRemote = params.includeRemote === undefined ? true : Boolean(params.includeRemote);
      const args = ["branch", "-vv", ...(includeRemote ? ["-a"] : [])];
      const { stdout } = await runGitCommand(args, baseCwd);
      return {
        content: [{ type: "text", text: stdout || "(no branches found)" }],
        details: { ok: true, count: stdout ? stdout.split("\n").length : 0 },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "gitBranch",
    label: "Create or delete branch",
    description: "Create a new git branch or safely delete an existing local branch.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["create", "delete"], description: "Operation to perform" },
        name: { type: "string", description: "Branch name" },
        startPoint: { type: "string", description: "Optional base commit/branch for creation" },
        force: { type: "boolean", description: "Use -D instead of -d when deleting (default false)" },
      },
      required: ["action", "name"],
    },
    execute: async (_id, params) => {
      const action = params.action === "delete" ? "delete" : "create";
      const name = String(params.name).trim();
      if (!name) throw new Error("Branch name is required.");
      const args =
        action === "create"
          ? ["branch", name, ...(params.startPoint ? [String(params.startPoint).trim()] : [])]
          : ["branch", params.force ? "-D" : "-d", name];
      const { stdout, stderr } = await runGitCommand(args, baseCwd);
      const text = [stdout, stderr].filter(Boolean).join("\n") || `${action}d branch '${name}'.`;
      return {
        content: [{ type: "text", text }],
        details: { ok: true, action, name },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "gitSwitch",
    label: "Switch branch or restore",
    description: "Switch to an existing branch (or create+switch) cleanly, or restore paths.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        branch: { type: "string", description: "Target branch name" },
        create: { type: "boolean", description: "Create the branch (-c) if it does not exist" },
      },
      required: ["branch"],
    },
    execute: async (_id, params) => {
      const branch = String(params.branch).trim();
      if (!branch) throw new Error("Branch name is required.");
      const args = ["switch", ...(params.create ? ["-c"] : []), branch];
      const { stdout, stderr } = await runGitCommand(args, baseCwd);
      return {
        content: [{ type: "text", text: [stdout, stderr].filter(Boolean).join("\n") || `Switched to '${branch}'.` }],
        details: { ok: true, branch },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "gitWorktree",
    label: "Manage git worktrees",
    description: "List, add, remove, or prune isolated git worktrees.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "add", "remove", "prune"], description: "Worktree action" },
        path: { type: "string", description: "Worktree directory path (for add/remove)" },
        branch: { type: "string", description: "Branch to checkout or create in worktree" },
        createBranch: { type: "boolean", description: "Pass -b <branch> when adding" },
      },
      required: ["action"],
    },
    execute: async (_id, params) => {
      const action = String(params.action);
      if (action === "list") {
        const { stdout } = await runGitCommand(["worktree", "list", "--porcelain"], baseCwd);
        return { content: [{ type: "text", text: stdout || "(no worktrees)" }], details: { ok: true, action } };
      }
      if (action === "prune") {
        const { stdout, stderr } = await runGitCommand(["worktree", "prune"], baseCwd);
        return {
          content: [{ type: "text", text: [stdout, stderr].filter(Boolean).join("\n") || "Pruned stale worktrees." }],
          details: { ok: true, action },
        };
      }
      if (!params.path) throw new Error("'path' is required for add/remove worktree");
      const wtPath = resolveToolPath(baseCwd, params.path);
      if (action === "add") {
        const args = ["worktree", "add"];
        if (params.createBranch && params.branch) args.push("-b", String(params.branch).trim());
        args.push(wtPath);
        if (!params.createBranch && params.branch) args.push(String(params.branch).trim());
        const { stdout, stderr } = await runGitCommand(args, baseCwd);
        return {
          content: [{ type: "text", text: [stdout, stderr].filter(Boolean).join("\n") || `Added worktree at ${wtPath}` }],
          details: { ok: true, action, path: wtPath },
        };
      }
      const { stdout, stderr } = await runGitCommand(["worktree", "remove", wtPath], baseCwd);
      return {
        content: [{ type: "text", text: [stdout, stderr].filter(Boolean).join("\n") || `Removed worktree ${wtPath}` }],
        details: { ok: true, action, path: wtPath },
      };
    },
  });
}

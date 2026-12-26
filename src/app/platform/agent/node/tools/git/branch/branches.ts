/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getAgentRuntimeConfig } from "../../../host/core/agentRuntimeConfig";
import { resolveToolPath } from "../../fs/workspace/paths";
import { registerGuardedTool } from "../../common/toolSafety";
import { resolveGitExecutionCwd, runGitCommand } from "../core/exec";

function applyConfiguredBranchPrefix(name: string): string {
  const cfg = getAgentRuntimeConfig();
  const prefix = cfg.branchPrefix.trim().replace(/\s+/g, "");
  if (!prefix || name === "main" || name === "master" || name.startsWith(prefix)) return name;
  return `${prefix}${name}`;
}

function assertSafeGitRef(raw: unknown, label: string): string {
  const value = String(raw ?? "").trim();
  if (!value) throw new Error(`${label} is required.`);
  if (
    value.startsWith("-") ||
    value.startsWith("/") ||
    value.endsWith("/") ||
    value.endsWith(".") ||
    value.endsWith(".lock") ||
    /[\s~^:?*\\[\x00-\x1f\x7f]/.test(value) ||
    value.includes("..") ||
    value.includes("@{")
  ) {
    throw new Error(`Invalid ${label}: '${value}'`);
  }
  return value;
}

export function registerGitBranchTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "gitBranches",
    label: "List git branches",
    description: "List local and remote git branches, active HEAD, upstream tracking, and ahead/behind counts.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        includeRemote: { type: "boolean", description: "Include remote-tracking branches (default true)" },
        cwd: { type: "string", description: "Optional repository directory within workspace" },
      },
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const execCwd = resolveGitExecutionCwd(ctx, baseCwd, params.cwd);
      const includeRemote = params.includeRemote === undefined ? true : Boolean(params.includeRemote);
      const args = ["branch", "-vv", ...(includeRemote ? ["-a"] : [])];
      const { stdout } = await runGitCommand(args, execCwd);
      return {
        content: [{ type: "text", text: stdout || "(no branches found)" }],
        details: { ok: true, count: stdout ? stdout.split("\n").length : 0 },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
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
        cwd: { type: "string", description: "Optional repository directory within workspace" },
      },
      required: ["action", "name"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const execCwd = resolveGitExecutionCwd(ctx, baseCwd, params.cwd);
      const action = params.action === "delete" ? "delete" : "create";
      const rawName = assertSafeGitRef(params.name, "branch name");
      const cfg = getAgentRuntimeConfig();
      if (action === "delete" && cfg.protectMainBranch && (rawName === "main" || rawName === "master")) {
        throw new Error(`Protected branch '${rawName}' cannot be deleted while Main Branch Protection is enabled.`);
      }
      const name = action === "create" ? applyConfiguredBranchPrefix(rawName) : rawName;
      const startPoint = params.startPoint ? assertSafeGitRef(params.startPoint, "startPoint") : undefined;
      const args =
        action === "create"
          ? ["branch", "--", name, ...(startPoint ? [startPoint] : [])]
          : ["branch", params.force ? "-D" : "-d", "--", name];
      const { stdout, stderr } = await runGitCommand(args, execCwd);
      const text = [stdout, stderr].filter(Boolean).join("\n") || `${action}d branch '${name}'.`;
      return {
        content: [{ type: "text", text }],
        details: { ok: true, action, name },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "gitSwitch",
    label: "Switch branch or restore",
    description: "Switch to an existing branch (or create+switch) cleanly, or restore paths.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        branch: { type: "string", description: "Target branch name" },
        create: { type: "boolean", description: "Create the branch (-c) if it does not exist" },
        cwd: { type: "string", description: "Optional repository directory within workspace" },
      },
      required: ["branch"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const execCwd = resolveGitExecutionCwd(ctx, baseCwd, params.cwd);
      const branch = assertSafeGitRef(params.branch, "branch name");
      const args = ["switch", ...(params.create ? ["-c"] : []), "--", branch];
      const { stdout, stderr } = await runGitCommand(args, execCwd);
      return {
        content: [{ type: "text", text: [stdout, stderr].filter(Boolean).join("\n") || `Switched to '${branch}'.` }],
        details: { ok: true, branch },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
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
        cwd: { type: "string", description: "Optional repository directory within workspace" },
      },
      required: ["action"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const execCwd = resolveGitExecutionCwd(ctx, baseCwd);
      const action = String(params.action);
      if (action === "list") {
        const { stdout } = await runGitCommand(["worktree", "list", "--porcelain"], execCwd);
        return { content: [{ type: "text", text: stdout || "(no worktrees)" }], details: { ok: true, action } };
      }
      if (action === "prune") {
        const { stdout, stderr } = await runGitCommand(["worktree", "prune"], execCwd);
        return {
          content: [{ type: "text", text: [stdout, stderr].filter(Boolean).join("\n") || "Pruned stale worktrees." }],
          details: { ok: true, action },
        };
      }
      if (!params.path) throw new Error("'path' is required for add/remove worktree");
      const wtPath = resolveToolPath(execCwd, params.path);
      if (action === "add") {
        const args = ["worktree", "add"];
        const branchRef = params.branch ? assertSafeGitRef(params.branch, "branch name") : undefined;
        if (params.createBranch && branchRef) args.push("-b", branchRef);
        args.push("--", wtPath);
        if (!params.createBranch && branchRef) args.push(branchRef);
        const { stdout, stderr } = await runGitCommand(args, execCwd);
        return {
          content: [{ type: "text", text: [stdout, stderr].filter(Boolean).join("\n") || `Added worktree at ${wtPath}` }],
          details: { ok: true, action, path: wtPath },
        };
      }
      const { stdout, stderr } = await runGitCommand(["worktree", "remove", "--", wtPath], execCwd);
      return {
        content: [{ type: "text", text: [stdout, stderr].filter(Boolean).join("\n") || `Removed worktree ${wtPath}` }],
        details: { ok: true, action, path: wtPath },
      };
    },
  });
}

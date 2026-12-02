/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerGuardedTool } from "../toolSafety";
import { runGitCommand } from "./exec";

export function registerGitStageCommitTools(pi: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(pi, {
    name: "gitStage",
    label: "Stage or unstage paths",
    description: "Stage (git add) or unstage (git reset HEAD) specified paths cleanly.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["stage", "unstage"], description: "Whether to stage or unstage paths" },
        paths: { type: "array", items: { type: "string" }, description: "Paths to stage/unstage" },
      },
      required: ["action", "paths"],
    },
    execute: async (_id, params) => {
      const action = params.action === "unstage" ? "unstage" : "stage";
      const paths = Array.isArray(params.paths) ? params.paths.map(String).filter(Boolean) : [];
      if (paths.length === 0) throw new Error("'paths' must include at least one path.");
      const args = action === "stage" ? ["add", "--", ...paths] : ["reset", "HEAD", "--", ...paths];
      await runGitCommand(args, baseCwd);
      const { stdout } = await runGitCommand(["status", "--short"], baseCwd);
      return {
        content: [{ type: "text", text: stdout || `${action}d ${paths.length} path(s).` }],
        details: { ok: true, action, paths },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "gitCommit",
    label: "Commit staged changes",
    description: "Create a git commit from currently staged changes with a non-empty commit message.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        message: { type: "string", description: "Commit message" },
        amend: { type: "boolean", description: "Amend previous commit (default false)" },
      },
      required: ["message"],
    },
    execute: async (_id, params) => {
      const message = String(params.message ?? "").trim();
      if (!message) throw new Error("Commit message cannot be empty.");
      const args = ["commit", ...(params.amend ? ["--amend"] : []), "-m", message];
      const { stdout, stderr } = await runGitCommand(args, baseCwd);
      return {
        content: [{ type: "text", text: [stdout, stderr].filter(Boolean).join("\n") }],
        details: { ok: true, amend: Boolean(params.amend) },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "gitStash",
    label: "Manage git stash",
    description: "Push, list, pop, apply, or drop git stashes.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "push", "pop", "apply", "drop"], description: "Stash operation" },
        message: { type: "string", description: "Optional stash message for push" },
        ref: { type: "string", description: "Optional stash ref e.g. stash@{0}" },
        includeUntracked: { type: "boolean", description: "Include untracked files on push" },
      },
      required: ["action"],
    },
    execute: async (_id, params) => {
      const action = String(params.action);
      if (action === "list") {
        const { stdout } = await runGitCommand(["stash", "list"], baseCwd);
        return { content: [{ type: "text", text: stdout || "(stash list is empty)" }], details: { ok: true, action } };
      }
      const args = ["stash", action];
      if (action === "push") {
        if (params.includeUntracked) args.push("-u");
        if (params.message) args.push("-m", String(params.message));
      } else if (params.ref) {
        args.push(String(params.ref).trim());
      }
      const { stdout, stderr } = await runGitCommand(args, baseCwd);
      return {
        content: [{ type: "text", text: [stdout, stderr].filter(Boolean).join("\n") || `git stash ${action} done.` }],
        details: { ok: true, action },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "gitRemote",
    label: "Sync git remote",
    description: "Fetch, pull (--ff-only by default), push, or inspect remotes without interactive prompts.",
    access: "network",
    timeoutMs: 45_000,
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "fetch", "pull", "push"], description: "Remote action" },
        remote: { type: "string", description: "Remote name (default origin)" },
        branch: { type: "string", description: "Optional branch name" },
      },
      required: ["action"],
    },
    execute: async (_id, params) => {
      const action = String(params.action);
      if (action === "list") {
        const { stdout } = await runGitCommand(["remote", "-v"], baseCwd);
        return { content: [{ type: "text", text: stdout || "(no remotes configured)" }], details: { ok: true } };
      }
      const remote = typeof params.remote === "string" && params.remote.trim() ? params.remote.trim() : "origin";
      const branch = typeof params.branch === "string" && params.branch.trim() ? params.branch.trim() : undefined;
      const args =
        action === "fetch"
          ? ["fetch", remote, ...(branch ? [branch] : [])]
          : action === "pull"
            ? ["pull", "--ff-only", remote, ...(branch ? [branch] : [])]
            : ["push", remote, ...(branch ? [branch] : [])];
      const { stdout, stderr } = await runGitCommand(args, baseCwd, 45_000);
      return {
        content: [{ type: "text", text: [stdout, stderr].filter(Boolean).join("\n") || `git ${action} completed.` }],
        details: { ok: true, action, remote, branch },
      };
    },
  });
}

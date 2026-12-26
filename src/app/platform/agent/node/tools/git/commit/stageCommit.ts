/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getAgentRuntimeConfig } from "../../../host/core/agentRuntimeConfig";
import { registerGuardedTool } from "../../common/toolSafety";
import { resolveGitExecutionCwd, runGitCommand } from "../core/exec";

export function registerGitStageCommitTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "gitStage",
    label: "Stage or unstage paths",
    description: "Stage (git add) or unstage (git reset HEAD) specified paths cleanly.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["stage", "unstage"], description: "Whether to stage or unstage paths" },
        paths: { type: "array", items: { type: "string" }, description: "Paths to stage/unstage" },
        cwd: { type: "string", description: "Optional repository directory within workspace" },
      },
      required: ["action", "paths"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const execCwd = resolveGitExecutionCwd(ctx, baseCwd, params.cwd);
      const action = params.action === "unstage" ? "unstage" : "stage";
      const paths = Array.isArray(params.paths) ? params.paths.map(String).filter(Boolean) : [];
      if (paths.length === 0) throw new Error("'paths' must include at least one path.");
      const args = action === "stage" ? ["add", "--", ...paths] : ["reset", "HEAD", "--", ...paths];
      await runGitCommand(args, execCwd);
      const { stdout } = await runGitCommand(["status", "--short"], execCwd);
      return {
        content: [{ type: "text", text: stdout || `${action}d ${paths.length} path(s).` }],
        details: { ok: true, action, paths },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "gitCommit",
    label: "Commit staged changes",
    description: "Create a git commit from currently staged changes with a non-empty commit message.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        message: { type: "string", description: "Commit message" },
        amend: { type: "boolean", description: "Amend previous commit (default false)" },
        cwd: { type: "string", description: "Optional repository directory within workspace" },
      },
      required: ["message"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const execCwd = resolveGitExecutionCwd(ctx, baseCwd, params.cwd);
      const rawMessage = String(params.message ?? "").trim();
      if (!rawMessage) throw new Error("Commit message cannot be empty.");
      const cfg = getAgentRuntimeConfig();
      const message = cfg.commitAttribution && !/^\s*Co-authored-by:/im.test(rawMessage)
        ? `${rawMessage}\n\nCo-authored-by: App Agent <agent@app.dev>`
        : rawMessage;
      const args = ["commit", ...(params.amend ? ["--amend"] : []), "-m", message];
      const { stdout, stderr } = await runGitCommand(args, execCwd);
      return {
        content: [{ type: "text", text: [stdout, stderr].filter(Boolean).join("\n") }],
        details: {
          ok: true,
          amend: Boolean(params.amend),
          attributed: cfg.commitAttribution,
          reviewRequested: cfg.autoReviewOnCommit,
          reviewApproach: cfg.reviewApproach,
        },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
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
        cwd: { type: "string", description: "Optional repository directory within workspace" },
      },
      required: ["action"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const execCwd = resolveGitExecutionCwd(ctx, baseCwd, params.cwd);
      const action = String(params.action);
      if (action === "list") {
        const { stdout } = await runGitCommand(["stash", "list"], execCwd);
        return { content: [{ type: "text", text: stdout || "(stash list is empty)" }], details: { ok: true, action } };
      }
      const args = ["stash", action];
      if (action === "push") {
        if (params.includeUntracked) args.push("-u");
        if (params.message) args.push("-m", String(params.message));
      } else if (params.ref) {
        args.push(String(params.ref).trim());
      }
      const { stdout, stderr } = await runGitCommand(args, execCwd);
      return {
        content: [{ type: "text", text: [stdout, stderr].filter(Boolean).join("\n") || `git stash ${action} done.` }],
        details: { ok: true, action },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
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
        cwd: { type: "string", description: "Optional repository directory within workspace" },
      },
      required: ["action"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const execCwd = resolveGitExecutionCwd(ctx, baseCwd, params.cwd);
      const action = String(params.action);
      if (action === "list") {
        const { stdout } = await runGitCommand(["remote", "-v"], execCwd);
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
      const { stdout, stderr } = await runGitCommand(args, execCwd, 45_000);
      return {
        content: [{ type: "text", text: [stdout, stderr].filter(Boolean).join("\n") || `git ${action} completed.` }],
        details: { ok: true, action, remote, branch },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "scmChanges",
    label: "Unified SCM changes",
    description:
      "Retrieve git changed files filtered by state ('unstaged', 'staged', 'merge-conflicts') along with bounded diffs in a single call.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        sourceControlState: {
          type: "array",
          items: { type: "string", enum: ["unstaged", "staged", "merge-conflicts"] },
          description: "Optional filter states (defaults to all)",
        },
        includeDiff: { type: "boolean", description: "Include unified diff text (default true)" },
        cwd: { type: "string", description: "Optional repository directory within workspace" },
      },
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const execCwd = resolveGitExecutionCwd(ctx, baseCwd, params.cwd);
      const states = new Set(
        Array.isArray(params.sourceControlState) && params.sourceControlState.length > 0
          ? params.sourceControlState.map(String)
          : ["unstaged", "staged", "merge-conflicts"],
      );
      const includeDiff = params.includeDiff !== false;
      const sections: string[] = [];

      if (states.has("merge-conflicts")) {
        const { stdout } = await runGitCommand(["diff", "--name-only", "--diff-filter=U"], execCwd);
        if (stdout.trim()) sections.push(`Merge conflicts:\n${stdout.trim()}`);
      }
      if (states.has("staged")) {
        const { stdout } = await runGitCommand(
          includeDiff ? ["diff", "--cached"] : ["diff", "--cached", "--name-status"],
          execCwd,
        );
        if (stdout.trim()) sections.push(`Staged changes:\n${stdout.trim().slice(0, 12_000)}`);
      }
      if (states.has("unstaged")) {
        const { stdout: statusOut } = await runGitCommand(["status", "--porcelain=v1"], execCwd);
        const untracked = statusOut
          .split(/\r?\n/)
          .filter((l) => l.startsWith("?? "))
          .map((l) => l.slice(3).trim());
        const { stdout: diffOut } = await runGitCommand(
          includeDiff ? ["diff"] : ["diff", "--name-status"],
          execCwd,
        );
        const parts = [diffOut.trim().slice(0, 12_000), untracked.length > 0 ? `Untracked:\n${untracked.join("\n")}` : ""]
          .filter(Boolean)
          .join("\n\n");
        if (parts) sections.push(`Unstaged changes:\n${parts}`);
      }

      return {
        content: [{ type: "text", text: sections.join("\n\n") || "Working tree clean — no matching SCM changes." }],
        details: { ok: true, states: [...states], count: sections.length },
      };
    },
  });
}

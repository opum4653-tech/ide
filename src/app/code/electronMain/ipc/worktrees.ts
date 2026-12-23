/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isAbsolute, relative, resolve } from "node:path";
import { wrapIpcHandler } from "./wrap";
import { optionalCwd, recordValue, requiredString } from "./validation";
import { listManagedWorktrees, pruneWorktreesByPolicy, removeWorktreeAtPath } from "../../../../../packages/agents/tools/src/git/branch/worktrees";

function isWithinRoot(root: string | null, cwd: string): boolean {
  if (!root) return false;
  const resolvedRoot = resolve(root);
  const resolvedCwd = resolve(cwd);
  const lhs = process.platform === "win32" ? resolvedRoot.toLowerCase() : resolvedRoot;
  const rhs = process.platform === "win32" ? resolvedCwd.toLowerCase() : resolvedCwd;
  const rel = relative(lhs, rhs);
  return !rel.startsWith("..") && !isAbsolute(rel);
}

export function registerWorktreesIpc(deps: {
  getTrustedRoot: () => string | null;
  isTrustedCwd: (cwd: string) => Promise<boolean>;
}): void {
  const resolveCwd = async (args: unknown) => {
    const input = args && typeof args === "object" ? (args as Record<string, unknown>) : {};
    const trustedRoot = deps.getTrustedRoot();
    const cwd = optionalCwd(input) ?? trustedRoot;
    if (!cwd) throw new Error("No active workspace path for worktrees operation.");
    if (!isWithinRoot(trustedRoot, cwd) && !(await deps.isTrustedCwd(cwd))) {
      throw new Error(`Workspace is not trusted: ${cwd}`);
    }
    return cwd;
  };

  wrapIpcHandler("worktrees:list", async (_e, args?: unknown) => {
    const cwd = await resolveCwd(args);
    return listManagedWorktrees(cwd);
  });

  wrapIpcHandler("worktrees:prune", async (_e, args?: unknown) => {
    const cwd = await resolveCwd(args);
    const input = args && typeof args === "object" ? (args as Record<string, unknown>) : {};
    return pruneWorktreesByPolicy(cwd, {
      ...(typeof input.maxWorktrees === "number" ? { maxWorktrees: input.maxWorktrees } : {}),
      ...(typeof input.maxWorktreeSizeGb === "number" ? { maxWorktreeSizeGb: input.maxWorktreeSizeGb } : {}),
    });
  });

  wrapIpcHandler("worktrees:remove", async (_e, args: unknown) => {
    const input = recordValue(args, "worktree remove payload");
    const cwd = await resolveCwd(input);
    const wtPath = requiredString(input.path, "path");
    const force = Boolean(input.force);
    return removeWorktreeAtPath(cwd, wtPath, force);
  });
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isProtectedDataPath } from "@app/storage";
import { getAgentRuntimeConfig } from "../../../agent/agentRuntimeConfig";
import { getSessionExecutionScope } from "../../executionScope";
import { isSensitiveFilePath, isWithinRoot, resolveToolPath } from "./paths";

export function extractSessionIdFromCtx(ctx?: unknown): string | undefined {
  const manager = (ctx as { sessionManager?: { getSessionId?: () => unknown } } | undefined)?.sessionManager;
  const sid = manager?.getSessionId?.();
  return typeof sid === "string" && sid.trim() ? sid.trim() : undefined;
}

function matchesReadAllowlist(absPath: string, patterns: readonly string[]): boolean {
  if (patterns.length === 0) return false;
  const normalizedTarget = (process.platform === "win32" ? absPath.toLowerCase() : absPath).trim();
  return patterns.some((raw) => {
    const p = (process.platform === "win32" ? raw.toLowerCase() : raw).trim();
    if (!p) return false;
    if (p === "*") return true;
    return normalizedTarget === p || normalizedTarget.startsWith(`${p}/`) || normalizedTarget.startsWith(`${p}\\`);
  });
}

export function canAccessOutsideRoot(
  ctx: unknown,
  mode: "read" | "write",
  resolvedTarget?: string,
): boolean {
  const cfg = getAgentRuntimeConfig();
  const scope = getSessionExecutionScope(extractSessionIdFromCtx(ctx));
  if (scope === "full_access" || cfg.runMode === "full_access") {
    return true;
  }
  if (mode === "read") {
    if (cfg.readAccess === "system") return true;
    if (resolvedTarget && matchesReadAllowlist(resolvedTarget, cfg.allowlists.read)) return true;
  }
  return false;
}

export function resolveScopedToolPath(
  baseCwd: string,
  targetPath?: unknown,
  options?: { ctx?: unknown; mode?: "read" | "write"; allowOutsideRoot?: boolean },
): string {
  const mode = options?.mode ?? "read";
  const candidate = resolveToolPath(baseCwd, targetPath, { allowOutsideRoot: true });
  if (isProtectedDataPath(candidate)) {
    throw new Error(`Protected data path blocked: ${candidate}`);
  }
  const cfg = getAgentRuntimeConfig();
  if (!isWithinRoot(baseCwd, candidate) && cfg.autoShieldSensitiveFiles && isSensitiveFilePath(candidate)) {
    throw new Error(`Sensitive external file blocked by autoShieldSensitiveFiles: ${candidate}`);
  }
  const allowOutside =
    options?.allowOutsideRoot === true || canAccessOutsideRoot(options?.ctx, mode, candidate);
  return resolveToolPath(baseCwd, targetPath, { allowOutsideRoot: allowOutside });
}

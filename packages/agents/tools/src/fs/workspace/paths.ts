/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, lstatSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep, win32 } from "node:path";
import ignore, { type Ignore } from "ignore";
import { getAgentRuntimeConfig } from "../../../../main/src/core/agentRuntimeConfig";
import { getAgentScratchRoot } from "./scratchWorkspace";

const SENSITIVE_SHIELD_PATTERNS = [".env", ".env.*", "*.pem", "*.key", "*.p12", "*.pfx", "id_rsa", "id_ed25519"];
const MAX_SYMLINK_HOPS = 16;

export function isUnsafePathSyntax(rawPath: string): boolean {
  if (!rawPath || rawPath.includes("\0")) return true;
  if (process.platform === "win32" || /^[A-Za-z]:/.test(rawPath) || rawPath.startsWith("\\\\")) {
    // Reject Win32 device/namespace paths (\\?\, \\.\, \??\) and drive-relative paths (C:foo.txt)
    if (/^(?:\\\\[?.]\\|\\\?\?\\)/.test(rawPath)) return true;
    if (/^[A-Za-z]:(?![\\/]|$)/.test(rawPath)) return true;
    // Reject NTFS Alternate Data Streams (e.g. C:\repo\file.txt:hidden or file.txt::$DATA)
    const afterDrive = rawPath.replace(/^[A-Za-z]:/, "");
    if (afterDrive.includes(":")) return true;
  }
  return false;
}

export function resolveActiveCwd(baseCwd: string, ctx?: unknown): string {
  const ctxCwd = (ctx as { cwd?: unknown } | undefined)?.cwd;
  return typeof ctxCwd === "string" && ctxCwd.trim() ? resolve(ctxCwd.trim()) : resolve(baseCwd);
}

export function resolveToolPath(
  baseCwd: string,
  targetPath?: unknown,
  options?: { allowOutsideRoot?: boolean },
): string {
  const raw = typeof targetPath === "string" ? targetPath.trim() : "";
  if (!raw) return resolve(baseCwd);
  if (isUnsafePathSyntax(raw)) {
    throw new Error(`Unsafe path syntax rejected: ${raw}`);
  }
  const resolved = isAbsolute(raw) ? resolve(raw) : resolve(baseCwd, raw);
  const scratchRoot = getAgentScratchRoot();
  if (
    options?.allowOutsideRoot !== true &&
    !isWithinRoot(baseCwd, resolved) &&
    !isWithinRoot(scratchRoot, resolved)
  ) {
    throw new Error(`Path escapes workspace root: ${raw}`);
  }
  return resolved;
}

/**
 * Resolves symlinks and Windows NTFS junctions/short paths via realpathSync.native,
 * walking up to the deepest existing ancestor (and handling broken symlinks fail-closed).
 */
export function resolveRealPath(targetPath: string, depth = 0): string {
  if (depth > MAX_SYMLINK_HOPS) {
    throw new Error(`Symlink recursion limit exceeded resolving path: ${targetPath}`);
  }
  let cur = resolve(targetPath);
  const trailing: string[] = [];
  for (;;) {
    try {
      const stat = lstatSync(cur);
      if (stat.isSymbolicLink()) {
        try {
          const real = realpathSync.native(cur);
          cur = real;
          break;
        } catch {
          // Broken symlink or junction: resolve link target relative to parent and continue checking
          const linkTarget = readlinkSync(cur);
          const nextTarget = isAbsolute(linkTarget) ? linkTarget : resolve(dirname(cur), linkTarget);
          cur = resolveRealPath(nextTarget, depth + 1);
          break;
        }
      }
      try {
        cur = realpathSync.native(cur);
      } catch {
        // Keep resolved ancestor if native realpath cannot open due to permissions
      }
      break;
    } catch {
      const parent = dirname(cur);
      if (parent === cur) break;
      const base = cur.slice(parent.length).replace(/^[\\/]+/, "");
      if (base) trailing.unshift(base);
      cur = parent;
    }
  }
  return trailing.length > 0 ? join(cur, ...trailing) : cur;
}

export function normalizePathForCompare(targetPath: string): string {
  const resolved = resolveRealPath(targetPath);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

export function isWithinRoot(root: string, candidate: string): boolean {
  if (!root || !candidate) return false;
  if (isUnsafePathSyntax(root) || isUnsafePathSyntax(candidate)) return false;
  // Reject bare drive-less root-relative paths on Windows when root is qualified or UNC mismatch
  const uncCandidate = candidate.startsWith("\\\\");
  const uncRoot = root.startsWith("\\\\");
  if (uncCandidate !== uncRoot) return false;
  try {
    const normRoot = normalizePathForCompare(root);
    const normCandidate = normalizePathForCompare(candidate);
    if (process.platform === "win32" || win32.isAbsolute(root)) {
      const rootPrefix = normRoot.slice(0, 2);
      const candPrefix = normCandidate.slice(0, 2);
      if (/^[a-z]:$/i.test(rootPrefix) && /^[a-z]:$/i.test(candPrefix) && rootPrefix.toLowerCase() !== candPrefix.toLowerCase()) {
        return false;
      }
    }
    const rel = relative(normRoot, normCandidate);
    if (rel === "") return true;
    if (rel === ".." || rel.startsWith(`..${sep}`) || rel.startsWith("../") || rel.startsWith("..\\")) {
      return false;
    }
    return !isAbsolute(rel);
  } catch {
    return false;
  }
}

export function loadWorkspaceIgnore(baseCwd: string): Ignore {
  const ig = ignore();
  const cfg = getAgentRuntimeConfig();
  ig.add([".git", "node_modules", ".appTrash"]);
  if (cfg.autoShieldSensitiveFiles) {
    ig.add(SENSITIVE_SHIELD_PATTERNS);
  }
  const files = cfg.hierarchicalIgnore
    ? [".gitignore", ".cursorignore", ".appignore"]
    : [".gitignore", ".appignore"];
  for (const name of files) {
    const file = join(baseCwd, name);
    if (!existsSync(file)) continue;
    try {
      ig.add(readFileSync(file, "utf8"));
    } catch {
      // Ignore unreadable ignore files
    }
  }
  return ig;
}

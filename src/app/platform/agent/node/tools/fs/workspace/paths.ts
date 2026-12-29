/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, lstatSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep, win32 } from "node:path";
import ignore, { type Ignore } from "ignore";
import { getAgentRuntimeConfig } from "../../../agent/agentRuntimeConfig";
import { getAgentScratchRoot } from "./scratchWorkspace";

const SENSITIVE_SHIELD_PATTERNS = [".env", ".env.*", "*.pem", "*.key", "*.p12", "*.pfx", "id_rsa", "id_ed25519"];
const MAX_SYMLINK_HOPS = 16;

/**
 * Normalizes Windows shell/MSYS/Git-Bash paths (e.g. `/C:/Users/...`, `\C:\Users\...`,
 * `/c/Users/...`, `/mnt/c/Users/...`, `/cygdrive/c/Users/...`) and leading `~`.
 */
export function normalizeInputToolPath(rawPath: string, platform: NodeJS.Platform = process.platform): string {
  let trimmed = rawPath.trim();
  if (!trimmed) return "";
  if (trimmed === "~") {
    return homedir();
  }
  if (trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    trimmed = resolve(homedir(), trimmed.slice(2));
  }
  if (platform === "win32") {
    const leadingDrive = /^[\\/]+([A-Za-z]:(?:[\\/]|$).*)/.exec(trimmed);
    if (leadingDrive?.[1]) {
      return leadingDrive[1];
    }
    const msysOrWsl = /^\/(?:mnt\/|cygdrive\/)?([a-zA-Z])(?:\/(.*))?$/.exec(trimmed);
    if (msysOrWsl?.[1]) {
      const rest = msysOrWsl[2] ?? "";
      return rest ? `${msysOrWsl[1].toUpperCase()}:/${rest}` : `${msysOrWsl[1].toUpperCase()}:/`;
    }
  }
  return trimmed;
}

export function isSensitiveFilePath(targetPath: string): boolean {
  const base = basename(targetPath).toLowerCase();
  return (
    base === ".env" ||
    base.startsWith(".env.") ||
    base === "id_rsa" ||
    base === "id_ed25519" ||
    /\.(?:pem|key|p12|pfx)$/i.test(base)
  );
}

export function isUnsafePathSyntax(rawPath: string): boolean {
  if (!rawPath || rawPath.includes("\0")) return true;
  const trimmed = rawPath.trim();
  if (!trimmed) return true;
  // Reject Win32 device/namespace paths before normalization (\\?\, \\.\, \??\)
  if (/^(?:\\\\[?.]\\|\\\?\?\\)/.test(trimmed)) return true;
  const normalized = normalizeInputToolPath(trimmed);
  if (process.platform === "win32" || /^[A-Za-z]:/.test(normalized) || normalized.startsWith("\\\\")) {
    // Reject drive-relative paths (C:foo.txt)
    if (/^[A-Za-z]:(?![\\/]|$)/.test(normalized)) return true;
    // Reject NTFS Alternate Data Streams (e.g. C:\repo\file.txt:hidden or file.txt::$DATA)
    const afterDrive = normalized.replace(/^[A-Za-z]:/, "");
    if (afterDrive.includes(":")) return true;
  }
  return false;
}

export function resolveActiveCwd(baseCwd: string, ctx?: unknown): string {
  const ctxCwd = (ctx as { cwd?: unknown } | undefined)?.cwd;
  return typeof ctxCwd === "string" && ctxCwd.trim()
    ? resolve(normalizeInputToolPath(ctxCwd.trim()))
    : resolve(normalizeInputToolPath(baseCwd));
}

export function resolveToolPath(
  baseCwd: string,
  targetPath?: unknown,
  options?: { allowOutsideRoot?: boolean },
): string {
  const rawInput = typeof targetPath === "string" ? targetPath.trim() : "";
  const normalizedBase = resolve(normalizeInputToolPath(baseCwd));
  if (!rawInput) return normalizedBase;
  if (isUnsafePathSyntax(rawInput)) {
    throw new Error(`Unsafe path syntax rejected: ${rawInput}`);
  }
  const normalized = normalizeInputToolPath(rawInput);
  const resolved = isAbsolute(normalized) ? resolve(normalized) : resolve(normalizedBase, normalized);
  const scratchRoot = getAgentScratchRoot();
  if (
    options?.allowOutsideRoot !== true &&
    !isWithinRoot(normalizedBase, resolved) &&
    !isWithinRoot(scratchRoot, resolved)
  ) {
    throw new Error(`Path escapes workspace root: ${rawInput}`);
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
  const normRootInput = normalizeInputToolPath(root);
  const normCandidateInput = normalizeInputToolPath(candidate);
  // Reject bare drive-less root-relative paths on Windows when root is qualified or UNC mismatch
  const uncCandidate = normCandidateInput.startsWith("\\\\");
  const uncRoot = normRootInput.startsWith("\\\\");
  if (uncCandidate !== uncRoot) return false;
  try {
    const normRoot = normalizePathForCompare(normRootInput);
    const normCandidate = normalizePathForCompare(normCandidateInput);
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

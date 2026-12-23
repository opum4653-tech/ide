/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isAbsolute, join, resolve } from "node:path";
import { agentHome, openStorageSync, SettingsStore } from "@app/storage";
import { isUnsafePathSyntax, isWithinRoot } from "../../../../../../packages/agents/tools/src/fs/workspace/paths";
import { isToolReadonly } from "../../../../../../packages/agents/tools/src/common/toolSafety";

export type ExecutionScope =
  | "full_access"
  | "ask";

const EXECUTION_SCOPE_KEY = "permission.executionScope";
const EXECUTION_SCOPE_APP_VERSION = "app-execution-scope";
const SESSION_SCOPE_KEY_PREFIX = "permission.executionScope.";

export const READONLY_TOOL_RE =
  /(^|[_:.])(read|glob|grep|search|list|find|snapshot|describe|status|info|usage|history|preview|query|fetch|export|view)([_:.]|$)/i;

let cachedStore: SettingsStore | null = null;
let cachedDriver: { close?: () => void } | null = null;
let cachedScope: ExecutionScope | null = null;
const cachedSessionScopes = new Map<string, ExecutionScope>();
let testDbPath: string | null = null;

function getSettingsStore(): SettingsStore | null {
  if (cachedStore) return cachedStore;
  try {
    const dbPath = testDbPath ?? join(agentHome(), "app-settings.sqlite");
    const opened = openStorageSync({
      filePath: dbPath,
      appVersion: EXECUTION_SCOPE_APP_VERSION,
    });
    cachedDriver = opened.driver as unknown as { close?: () => void };
    cachedStore = new SettingsStore({ driver: opened.driver });
    return cachedStore;
  } catch {
    return null;
  }
}

export function resetExecutionScopeCacheForTest(dbPath?: string | null): void {
  try {
    cachedDriver?.close?.();
  } catch {
    // ignore close error in test reset
  }
  cachedDriver = null;
  cachedStore = null;
  cachedScope = null;
  cachedSessionScopes.clear();
  if (dbPath !== undefined) testDbPath = dbPath;
}

export function normalizeExecutionScope(raw: unknown): ExecutionScope {
  if (raw === "full_access" || raw === "desktop") {
    return "full_access";
  }
  return "ask";
}

export function getExecutionScope(): ExecutionScope {
  if (cachedScope) return cachedScope;
  try {
    const raw = getSettingsStore()?.get("permission", EXECUTION_SCOPE_KEY)?.value;
    if (typeof raw === "string") {
      cachedScope = normalizeExecutionScope(raw);
      return cachedScope;
    }
  } catch {
    // Fall back to ask mode when storage is unavailable.
  }
  cachedScope = "ask";
  return "ask";
}

export function setExecutionScope(scope: unknown): ExecutionScope {
  const normalized = normalizeExecutionScope(scope);
  cachedScope = normalized;
  try {
    getSettingsStore()?.set("permission", EXECUTION_SCOPE_KEY, normalized);
  } catch {
    // Keep in-memory scope active even if disk write fails.
  }
  return normalized;
}

export function getSessionExecutionScope(sessionId?: string | null): ExecutionScope {
  const sid = typeof sessionId === "string" ? sessionId.trim() : "";
  if (!sid) return getExecutionScope();
  const cached = cachedSessionScopes.get(sid);
  if (cached) return cached;
  try {
    const raw = getSettingsStore()?.get("permission", `${SESSION_SCOPE_KEY_PREFIX}${sid}`)?.value;
    if (typeof raw === "string") {
      const normalized = normalizeExecutionScope(raw);
      cachedSessionScopes.set(sid, normalized);
      return normalized;
    }
  } catch {
    // Fall back to global scope if session lookup fails.
  }
  return getExecutionScope();
}

export function setSessionExecutionScope(sessionId: string | undefined | null, scope: unknown): ExecutionScope {
  const sid = typeof sessionId === "string" ? sessionId.trim() : "";
  if (!sid) return setExecutionScope(scope);
  const normalized = normalizeExecutionScope(scope);
  cachedSessionScopes.set(sid, normalized);
  try {
    getSettingsStore()?.set("permission", `${SESSION_SCOPE_KEY_PREFIX}${sid}`, normalized);
  } catch {
    // Keep in-memory scope active even if disk write fails.
  }
  return normalized;
}

const TARGET_PATH_INPUT_KEYS = [
  "path",
  "file_path",
  "filePath",
  "target_file",
  "targetFile",
  "targetPath",
  "file",
  "source",
  "destination",
  "destinationDir",
  "outputPath",
  "dbPath",
  "archivePath",
  "directory",
  "dir",
  "dirPath",
  "envPath",
  "examplePath",
  "reportPath",
  "cwd",
] as const;

function hasRelativeTraversal(val: string): boolean {
  return /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(val);
}

function normalizeCandidatePath(rawVal: string, baseCwd?: string): string | undefined {
  const val = rawVal.trim();
  if (!val) return undefined;
  if (isUnsafePathSyntax(val)) return val;
  if (isAbsolute(val)) return val;
  if (baseCwd && baseCwd.trim()) return resolve(baseCwd.trim(), val);
  if (hasRelativeTraversal(val)) return resolve(val);
  return undefined;
}

export function isPathWithinProjects(
  targetPath: string,
  projectRoots: readonly string[],
): boolean {
  if (!targetPath || projectRoots.length === 0) return false;
  return projectRoots.some((root) => Boolean(root) && isWithinRoot(root, targetPath));
}

export function areAllPathsWithinProjects(
  targetPaths: readonly string[],
  projectRoots: readonly string[],
): { ok: boolean; outsidePath?: string } {
  if (targetPaths.length === 0) return { ok: true };
  if (projectRoots.length === 0) return { ok: false, outsidePath: targetPaths[0] };
  for (const p of targetPaths) {
    if (!isPathWithinProjects(p, projectRoots)) {
      return { ok: false, outsidePath: p };
    }
  }
  return { ok: true };
}

export function extractTargetPathsFromToolRequest(request: {
  pattern?: string;
  path?: string;
  cwd?: string;
  input?: Record<string, unknown>;
}): string[] {
  const results: string[] = [];
  const push = (candidate: string | undefined): void => {
    if (candidate && !results.includes(candidate)) results.push(candidate);
  };
  if (typeof request.path === "string") {
    push(normalizeCandidatePath(request.path, request.cwd));
  }
  if (typeof request.pattern === "string") {
    const p = request.pattern.trim();
    if (p && (isUnsafePathSyntax(p) || isAbsolute(p))) {
      push(p);
    }
  }
  const input = request.input;
  if (input && typeof input === "object") {
    for (const key of TARGET_PATH_INPUT_KEYS) {
      const val = input[key];
      if (typeof val === "string") {
        push(normalizeCandidatePath(val, request.cwd));
      }
    }
    for (const arrayKey of ["sources", "paths", "files", "edits", "items"] as const) {
      const entries = input[arrayKey];
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        if (typeof entry === "string") {
          push(normalizeCandidatePath(entry, request.cwd));
          continue;
        }
        if (entry && typeof entry === "object") {
          const rec = entry as Record<string, unknown>;
          for (const key of ["path", "filePath", "file_path", "file"]) {
            if (typeof rec[key] === "string") {
              push(normalizeCandidatePath(rec[key] as string, request.cwd));
            }
          }
        }
      }
    }
  }
  return results;
}

export function extractTargetPathFromToolRequest(request: {
  pattern?: string;
  path?: string;
  cwd?: string;
  input?: Record<string, unknown>;
}): string | undefined {
  return extractTargetPathsFromToolRequest(request)[0];
}

export function evaluateExecutionScope(opts: {
  scope: ExecutionScope;
  toolName: string;
  targetPath: string | undefined;
  targetPaths?: readonly string[];
  projectRoots: readonly string[];
}): { decision: "pass" | "ask" | "deny"; reason?: string } {
  const { scope, toolName, targetPath, targetPaths, projectRoots } = opts;
  if (scope === "full_access") {
    return { decision: "pass" };
  }

  if (!isToolReadonly(toolName)) {
    return {
      decision: "ask",
      reason: `Ask mode: permission required before running "${toolName}".`,
    };
  }

  const allPaths = targetPaths && targetPaths.length > 0 ? targetPaths : targetPath ? [targetPath] : [];
  const check = areAllPathsWithinProjects(allPaths, projectRoots);
  if (!check.ok && allPaths.length > 0) {
    return {
      decision: "ask",
      reason: `Ask mode: "${check.outsidePath ?? targetPath}" is outside your added project folders.`,
    };
  }

  return { decision: "pass" };
}

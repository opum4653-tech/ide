/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isAbsolute, relative, resolve, join } from "node:path";
import { agentHome, openStorageSync, SettingsStore } from "@ninide/storage";
import { isToolReadonly } from "../agent/tools/toolSafety";

export type ExecutionScope =
  | "full_access"
  | "ask";

const EXECUTION_SCOPE_KEY = "permission.executionScope";
const EXECUTION_SCOPE_APP_VERSION = "ninide-execution-scope";

export const READONLY_TOOL_RE =
  /(^|[_:.])(read|glob|grep|search|list|find|snapshot|describe|status|info|usage|history|preview|query|fetch|export|view)([_:.]|$)/i;

let cachedStore: SettingsStore | null = null;
let cachedDriver: { close?: () => void } | null = null;
let cachedScope: ExecutionScope | null = null;
let testDbPath: string | null = null;

function getSettingsStore(): SettingsStore | null {
  if (cachedStore) return cachedStore;
  try {
    const dbPath = testDbPath ?? join(agentHome(), "ninide-settings.sqlite");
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

function normalizeForComparison(target: string): string {
  const resolved = resolve(target);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

export function isPathWithinProjects(
  targetPath: string,
  projectRoots: readonly string[],
): boolean {
  if (!targetPath || projectRoots.length === 0) return false;
  const candidate = normalizeForComparison(targetPath);
  for (const root of projectRoots) {
    if (!root) continue;
    const normRoot = normalizeForComparison(root);
    const rel = relative(normRoot, candidate);
    if (rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))) {
      return true;
    }
  }
  return false;
}

export function extractTargetPathFromToolRequest(request: {
  pattern?: string;
  path?: string;
  cwd?: string;
  input?: Record<string, unknown>;
}): string | undefined {
  if (typeof request.path === "string" && isAbsolute(request.path)) return request.path;
  if (typeof request.pattern === "string" && isAbsolute(request.pattern)) return request.pattern;
  const input = request.input;
  if (input && typeof input === "object") {
    for (const key of ["path", "file_path", "target_file", "cwd", "directory", "dir"]) {
      const val = input[key];
      if (typeof val === "string" && isAbsolute(val)) return val;
    }
  }
  return undefined;
}

export function evaluateExecutionScope(opts: {
  scope: ExecutionScope;
  toolName: string;
  targetPath: string | undefined;
  projectRoots: readonly string[];
}): { decision: "pass" | "ask" | "deny"; reason?: string } {
  const { scope, toolName, targetPath, projectRoots } = opts;
  if (scope === "full_access") {
    return { decision: "pass" };
  }

  if (!isToolReadonly(toolName)) {
    return {
      decision: "ask",
      reason: `Ask mode: permission required before running "${toolName}".`,
    };
  }

  if (targetPath && !isPathWithinProjects(targetPath, projectRoots)) {
    return {
      decision: "ask",
      reason: `Ask mode: "${targetPath}" is outside your added project folders.`,
    };
  }

  return { decision: "pass" };
}

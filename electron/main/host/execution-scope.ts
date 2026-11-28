import { isAbsolute, relative, resolve } from "node:path";
import { join } from "node:path";
import { agentHome, openStorageSync, SettingsStore } from "@ninide/storage";

export type ExecutionScope =
  | "project_strict"
  | "project_ask"
  | "read_only"
  | "desktop";

const EXECUTION_SCOPE_KEY = "permission.executionScope";
const EXECUTION_SCOPE_APP_VERSION = "ninide-execution-scope";

const READONLY_TOOL_RE =
  /(^|[_:.])(read|glob|grep|search|list|find|snapshot|describe|status|info|usage|history|preview|query|fetch|export|view)([_:.]|$)/i;

let cachedStore: SettingsStore | null = null;
let cachedScope: ExecutionScope | null = null;

function getSettingsStore(): SettingsStore | null {
  if (cachedStore) return cachedStore;
  try {
    const dbPath = join(agentHome(), "ninide-settings.sqlite");
    const opened = openStorageSync({
      filePath: dbPath,
      appVersion: EXECUTION_SCOPE_APP_VERSION,
    });
    cachedStore = new SettingsStore({ driver: opened.driver });
    return cachedStore;
  } catch {
    return null;
  }
}

export function normalizeExecutionScope(raw: unknown): ExecutionScope {
  if (raw === "project_strict" || raw === "project_ask" || raw === "read_only" || raw === "desktop") {
    return raw;
  }
  if (raw === "project") return "project_ask";
  return "project_ask";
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
    // Fall back to project-scoped ask mode when storage is unavailable.
  }
  cachedScope = "project_ask";
  return "project_ask";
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
  if (scope === "desktop") {
    return { decision: "pass" };
  }

  if (scope === "read_only" && !READONLY_TOOL_RE.test(toolName)) {
    return {
      decision: "deny",
      reason: `Read-Only scope: tool "${toolName}" is blocked because only inspection tools are permitted.`,
    };
  }

  if (targetPath && !isPathWithinProjects(targetPath, projectRoots)) {
    if (scope === "project_strict" || scope === "read_only") {
      return {
        decision: "deny",
        reason: `Strict Project scope: "${targetPath}" is outside your added project folders and is blocked.`,
      };
    }
    return {
      decision: "ask",
      reason: `Project Only scope: "${targetPath}" is outside your added project folders. Confirm to allow once or switch to Full Desktop.`,
    };
  }

  return { decision: "pass" };
}

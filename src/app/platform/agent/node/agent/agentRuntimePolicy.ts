/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isProtectedDataPath } from "@app/storage";
import { checkCommandRisk } from "@app/platform/security/commandRisk";
import {
  areAllPathsWithinProjects,
  extractTargetPathsFromToolRequest,
  isPathWithinProjects,
} from "../tools/executionScope";
import { isUnsafePathSyntax } from "../tools/fs/workspace/paths";
import { getToolAccessLevel } from "../tools/common/toolSafety";
import type { AgentRuntimeConfig } from "./agentRuntimeConfig";
import { extractMcpServerName } from "./billingPolicy";

export type RuntimePolicyDecision =
  | { action: "allow"; reason: string }
  | { action: "ask"; reason: string }
  | { action: "deny"; reason: string };

const SHELL_TOOL_NAMES = new Set(["bash", "powershell", "pwsh", "execute_command", "run_terminal_command", "apply_command", "ptySpawn", "ptySend", "bgStart", "monitor"]);
const READ_TOOL_NAMES = new Set([
  "read",
  "readBatch",
  "grep",
  "find",
  "ls",
  "fsStat",
  "fsTree",
  "fsHash",
  "fsDiff",
  "docRead",
  "astOutline",
  "astDef",
  "astRefs",
  "astCalls",
  "astFnBody",
  "astRenamePreview",
  "astTypecheck",
  "astDeadCode",
  "workspace_repomap",
  "searchSubagent",
  "git_status",
  "git_diff",
  "git_log",
  "gitBranches",
  "gitBlame",
  "gitSearch",
  "gitConflicts",
  "scmChanges",
  "workspace_diagnostics",
  "impactAnalysis",
  "toolSearch",
  "codebaseSearch",
  "memory_recall",
  "memoryResolveUri",
  "openEditors",
  "searchResults",
  "terminalSelection",
  "terminalLastCommand",
  "workspaceSymbols",
  "notebookSummary",
  "notebookCellOutput",
  "projectSetupInfo",
  "vscodeApiDocs",
  "marketplaceSearch",
  "testFailure",
  "monoGraph",
  "compareFiles",
  "viewImage",
  "testFind",
  "covRead",
  "pkgInfo",
  "taskList",
  "taskOutput",
  "watchStatus",
  "historySearch",
  "historyRead",
  "projectMemoryList",
  "projectMemoryRead",
  "sessionSearch",
  "inspectRunStatus",
  "listUploadedFiles",
  "planGet",
  "ckptDiff",
  "artRead",
  "codeRank",
  "dtsLookup",
  "skillRead",
  "reviewSkillPackage",
  "multiPerspectiveReview",
]);
const WRITE_TOOL_NAMES = new Set([
  "write", "edit", "multiEdit", "apply_patch", "fsCopy", "fsMove", "fsRenameBatch",
  "fsReplaceInFiles", "dirCreate", "zipCreate", "zipExtract", "astRename",
  "astReplaceSymbolBody", "astInsertAfterSymbol", "astInsertBeforeSymbol", "astImports",
  "codeFormat", "lspRename", "cfgPatch", "dbExec", "skillWrite",
  "projectMemoryWrite", "projectMemoryEdit", "projectMemoryDelete",
]);
const DELETE_TOOL_NAMES = new Set(["fsTrash", "ckptLoad", "procKill", "dbExec", "projectMemoryDelete", "team_delete"]);

const DESTRUCTIVE_SHELL_RE = /\b(rm\s+(?:-[a-zA-Z]*[rf][a-zA-Z]*|--recursive|--force)\b|rmdir\b|unlink\b|shred\b|truncate\b|del\s+(?:\/[sfq]|[^\s])|rd\s+\/s|erase\b|Remove-Item\b.*\b-(?:Recurse|Force)\b|git\s+reset\s+--hard|git\s+clean\s+-[fd]+)/i;

function matchesPathOrCommandPattern(value: string, patterns: readonly string[]): boolean {
  if (!value || patterns.length === 0) return false;
  const target = (process.platform === "win32" ? value.toLowerCase() : value).trim();
  return patterns.some((raw) => {
    const p = (process.platform === "win32" ? raw.toLowerCase() : raw).trim();
    if (!p) return false;
    if (p === "*") return true;
    return target === p || target.startsWith(`${p}/`) || target.startsWith(`${p}\\`);
  });
}

function matchesShellAllowlist(command: string, patterns: readonly string[]): boolean {
  if (!command || patterns.length === 0) return false;
  const trimmed = command.trim();
  // Never allow chained/subshell commands to bypass prefix allowlists.
  if (/[;&|`\r\n]|\$\(|\$\{/.test(trimmed)) return false;
  const target = process.platform === "win32" ? trimmed.toLowerCase() : trimmed;
  return patterns.some((raw) => {
    const p = (process.platform === "win32" ? raw.toLowerCase() : raw).trim();
    if (!p) return false;
    return target === p || target.startsWith(`${p} `);
  });
}

function matchesHostPattern(hostname: string, url: string, patterns: readonly string[]): boolean {
  if (patterns.length === 0) return true;
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return patterns.some((raw) => {
    const p = raw.trim().toLowerCase();
    if (!p) return false;
    if (p === "*") return true;
    if (p.startsWith("http://") || p.startsWith("https://")) {
      return url.toLowerCase().startsWith(p);
    }
    if (p.startsWith("*.")) {
      const suffix = p.slice(1);
      return host.endsWith(suffix) && host.length > suffix.length;
    }
    return host === p;
  });
}

function matchesMcpAllowlist(serverName: string, toolName: string, patterns: readonly string[]): boolean {
  if (!serverName || patterns.length === 0) return false;
  const server = process.platform === "win32" ? serverName.toLowerCase() : serverName;
  const tool = process.platform === "win32" ? toolName.toLowerCase() : toolName;
  return patterns.some((raw) => {
    const p = (process.platform === "win32" ? raw.toLowerCase() : raw).trim();
    if (!p) return false;
    if (p === "*") return true;
    if (p.endsWith("*")) {
      const prefix = p.slice(0, -1);
      return prefix.length > 0 && (server.startsWith(prefix) || tool.startsWith(prefix));
    }
    return server === p || tool === p;
  });
}

export function isFetchUrlAllowed(url: string, config: AgentRuntimeConfig): boolean {
  if (config.allowlists.fetch.length === 0) return true;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    return matchesHostPattern(parsed.hostname, url, config.allowlists.fetch);
  } catch {
    return false;
  }
}

export function evaluateRuntimeToolPolicy(
  toolName: string,
  input: unknown,
  config: AgentRuntimeConfig,
  projectRoots: readonly string[],
): RuntimePolicyDecision {
  const args = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;

  if (toolName === "web_search" && !config.webSearchEnabled) {
    return { action: "deny", reason: "web_search is disabled in Agents Settings." };
  }
  if (toolName === "web_fetch" && !config.webFetchEnabled) {
    return { action: "deny", reason: "web_fetch is disabled in Agents Settings." };
  }
  if (toolName === "web_fetch" && typeof args.url === "string" && args.url.trim() && !isFetchUrlAllowed(args.url.trim(), config)) {
    return { action: "deny", reason: `web_fetch URL blocked by Fetch allowlist: ${args.url}` };
  }
  if (toolName === "web_search" && config.autoAcceptWebSearch) {
    return { action: "allow", reason: "autoAcceptWebSearch enabled" };
  }

  // Never bypass unsafe path syntax checks or protected data path checks even in full_access mode.
  const rawCandidatePaths = extractTargetPathsFromToolRequest({
    cwd: projectRoots[0],
    input: args,
  });
  for (const p of rawCandidatePaths) {
    if (isUnsafePathSyntax(p)) {
      return { action: "deny", reason: `Unsafe path syntax rejected: ${p}` };
    }
    if (isProtectedDataPath(p)) {
      return { action: "deny", reason: `Protected data path blocked: ${p}` };
    }
  }
  if (Array.isArray(args.edits)) {
    for (const edit of args.edits) {
      if (edit && typeof edit === "object") {
        const e = edit as Record<string, unknown>;
        for (const k of ["path", "filePath", "file"]) {
          if (typeof e[k] === "string") {
            const candidate = e[k] as string;
            if (isUnsafePathSyntax(candidate)) {
              return { action: "deny", reason: `Unsafe path syntax rejected: ${candidate}` };
            }
            if (isProtectedDataPath(candidate)) {
              return { action: "deny", reason: `Protected data path blocked: ${candidate}` };
            }
          }
        }
      }
    }
  }

  if (config.runMode === "full_access") {
    return { action: "allow", reason: "Run Mode set to Full Access" };
  }

  const commandText =
    typeof args.command === "string"
      ? args.command
      : typeof args.cmd === "string"
        ? args.cmd
        : typeof args.input === "string"
          ? args.input
          : typeof args.pattern === "string"
            ? args.pattern
            : "";

  if (config.fileDeletionProtection) {
    if (DELETE_TOOL_NAMES.has(toolName) || (SHELL_TOOL_NAMES.has(toolName) && DESTRUCTIVE_SHELL_RE.test(commandText))) {
      return { action: "ask", reason: "File-Deletion Protection requires explicit confirmation." };
    }
  }

  const targetPaths = extractTargetPathsFromToolRequest({
    path:
      typeof args.path === "string"
        ? args.path
        : typeof args.destination === "string"
          ? args.destination
          : typeof args.filePath === "string"
            ? args.filePath
            : typeof args.file_path === "string"
              ? args.file_path
              : typeof args.file === "string"
                ? args.file
                : undefined,
    cwd: projectRoots[0],
    pattern: typeof args.pattern === "string" ? args.pattern : undefined,
    input: args,
  });

  const toolAccess = getToolAccessLevel(toolName);
  const mayMutateFiles = toolAccess === "write" || toolAccess === "destructive" || toolAccess === "exec";
  if (config.externalFileProtection && mayMutateFiles && targetPaths.length > 0 && projectRoots.length > 0) {
    const check = areAllPathsWithinProjects(targetPaths, projectRoots);
    if (!check.ok) {
      return { action: "ask", reason: `External-File Protection blocked automatic write outside workspace: ${check.outsidePath}` };
    }
  }

  const isMcpCandidate = toolName.startsWith("mcp__") || toolName.startsWith("mcp_") || toolName.includes(":");
  const isReadonlyTool = READ_TOOL_NAMES.has(toolName) || (toolAccess === "readonly" && !isMcpCandidate);
  if (isReadonlyTool) {
    const outsideReads =
      projectRoots.length > 0 ? targetPaths.filter((p) => !isPathWithinProjects(p, projectRoots)) : [];
    if (outsideReads.length > 0) {
      if (outsideReads.every((p) => matchesPathOrCommandPattern(p, config.allowlists.read))) {
        return { action: "allow", reason: "Matched Read allowlist" };
      }
      if (config.readAccess === "workspace") {
        return { action: "deny", reason: `Read Access restricted to workspace only: ${outsideReads[0]}` };
      }
      if (config.readAccess === "prompt") {
        return { action: "ask", reason: `Read Access requires confirmation outside workspace: ${outsideReads[0]}` };
      }
      return { action: "allow", reason: "Read Access set to System" };
    }
    return { action: "allow", reason: "Workspace readonly inspection" };
  }

  if (SHELL_TOOL_NAMES.has(toolName) && matchesShellAllowlist(commandText, config.allowlists.shell)) {
    return { action: "allow", reason: "Matched Shell allowlist" };
  }

  const mcpServer = extractMcpServerName(toolName);
  if (mcpServer && matchesMcpAllowlist(mcpServer, toolName, config.allowlists.mcp)) {
    return { action: "allow", reason: `Matched MCP allowlist (${mcpServer})` };
  }

  if (config.runMode === "auto_review") {
    if (isReadonlyTool) {
      return { action: "allow", reason: "Auto-Review allows readonly inspection" };
    }
    if (SHELL_TOOL_NAMES.has(toolName) && commandText) {
      const risk = checkCommandRisk(commandText);
      if (risk.level === "high") {
        return { action: "ask", reason: `Auto-Review flagged high-risk command: ${risk.reasons.join(", ") || commandText}` };
      }
      return { action: "allow", reason: "Auto-Review classified shell command as safe" };
    }
    if (WRITE_TOOL_NAMES.has(toolName)) {
      return { action: "allow", reason: "Auto-Review allows workspace file edits" };
    }
  }

  return { action: "ask", reason: "Run Mode requires confirmation" };
}

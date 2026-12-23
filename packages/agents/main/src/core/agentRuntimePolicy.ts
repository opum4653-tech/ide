/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { checkCommandRisk } from "@app/platform/security/command-risk";
import {
  areAllPathsWithinProjects,
  extractTargetPathsFromToolRequest,
  isPathWithinProjects,
} from "../../../../../src/app/code/electronMain/host/core/executionScope";
import { isUnsafePathSyntax } from "../../../tools/src/fs/workspace/paths";
import { getToolAccessLevel } from "../../../tools/src/common/toolSafety";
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
const WRITE_TOOL_NAMES = new Set(["write", "edit", "multiEdit", "apply_patch", "fsCopy", "fsMove", "fsRenameBatch", "zipExtract", "astRename", "astImports", "codeFormat"]);
const DELETE_TOOL_NAMES = new Set(["fsTrash", "ckptLoad"]);

const DESTRUCTIVE_SHELL_RE = /\b(rm\s+-[rf]*\b|rmdir\b|del\s+\/[sfq]|erase\b|Remove-Item\b.*\b-Recurse\b|git\s+reset\s+--hard|git\s+clean\s+-[fd]+)/i;

function matchesPattern(value: string, patterns: readonly string[]): boolean {
  if (!value || patterns.length === 0) return false;
  const target = process.platform === "win32" ? value.toLowerCase() : value;
  return patterns.some((raw) => {
    const p = (process.platform === "win32" ? raw.toLowerCase() : raw).trim();
    if (!p) return false;
    return target === p || target.startsWith(p) || target.includes(p);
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
    const hostname = new URL(url).hostname;
    return matchesPattern(url, config.allowlists.fetch) || matchesPattern(hostname, config.allowlists.fetch);
  } catch {
    return matchesPattern(url, config.allowlists.fetch);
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

  // Never bypass unsafe path syntax checks (\0, NT device paths, NTFS ADS) even in full_access mode.
  const rawCandidatePaths = extractTargetPathsFromToolRequest({
    cwd: projectRoots[0],
    input: args,
  });
  for (const p of rawCandidatePaths) {
    if (isUnsafePathSyntax(p)) {
      return { action: "deny", reason: `Unsafe path syntax rejected: ${p}` };
    }
  }
  if (Array.isArray(args.edits)) {
    for (const edit of args.edits) {
      if (edit && typeof edit === "object") {
        const e = edit as Record<string, unknown>;
        for (const k of ["path", "filePath", "file"]) {
          if (typeof e[k] === "string" && isUnsafePathSyntax(e[k] as string)) {
            return { action: "deny", reason: `Unsafe path syntax rejected: ${String(e[k])}` };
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
      if (outsideReads.every((p) => matchesPattern(p, config.allowlists.read))) {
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

  if (SHELL_TOOL_NAMES.has(toolName) && matchesPattern(commandText, config.allowlists.shell)) {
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

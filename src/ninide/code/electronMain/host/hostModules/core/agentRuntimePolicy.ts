/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { checkCommandRisk } from "@ninide/platform/security/command-risk";
import { extractTargetPathFromToolRequest, isPathWithinProjects } from "../../core/executionScope";
import { getToolAccessLevel } from "../../extensions/toolSafety";
import type { AgentRuntimeConfig } from "./agentRuntimeConfig";

export type RuntimePolicyDecision =
  | { action: "allow"; reason: string }
  | { action: "ask"; reason: string }
  | { action: "deny"; reason: string };

const SHELL_TOOL_NAMES = new Set(["bash", "powershell", "pwsh", "execute_command", "run_terminal_command", "apply_command", "ptySpawn", "ptySend", "bgStart"]);
const READ_TOOL_NAMES = new Set(["read", "grep", "find", "ls", "fsStat", "fsTree", "fsHash", "fsDiff", "docRead", "astOutline", "astDef", "astRefs", "astCalls", "astFnBody"]);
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

  const targetPath = extractTargetPathFromToolRequest({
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
    pattern: typeof args.pattern === "string" ? args.pattern : undefined,
    input: args,
  });

  const toolAccess = getToolAccessLevel(toolName);
  const mayMutateFiles = toolAccess === "write" || toolAccess === "destructive" || toolAccess === "exec";
  if (config.externalFileProtection && mayMutateFiles && targetPath && projectRoots.length > 0) {
    if (!isPathWithinProjects(targetPath, projectRoots)) {
      return { action: "ask", reason: `External-File Protection blocked automatic write outside workspace: ${targetPath}` };
    }
  }

  if (READ_TOOL_NAMES.has(toolName)) {
    if (targetPath && projectRoots.length > 0 && !isPathWithinProjects(targetPath, projectRoots)) {
      if (matchesPattern(targetPath, config.allowlists.read)) {
        return { action: "allow", reason: "Matched Read allowlist" };
      }
      if (config.readAccess === "workspace") {
        return { action: "deny", reason: `Read Access restricted to workspace only: ${targetPath}` };
      }
      if (config.readAccess === "prompt") {
        return { action: "ask", reason: `Read Access requires confirmation outside workspace: ${targetPath}` };
      }
      return { action: "allow", reason: "Read Access set to System" };
    }
    return { action: "allow", reason: "Workspace readonly inspection" };
  }

  if (SHELL_TOOL_NAMES.has(toolName) && matchesPattern(commandText, config.allowlists.shell)) {
    return { action: "allow", reason: "Matched Shell allowlist" };
  }

  if (toolName.startsWith("mcp_") || toolName.includes(":")) {
    const serverName = toolName.split(/[:_]/)[0] ?? toolName;
    if (matchesPattern(serverName, config.allowlists.mcp) || matchesPattern(toolName, config.allowlists.mcp)) {
      return { action: "allow", reason: "Matched MCP allowlist" };
    }
  }

  if (config.runMode === "full_access") {
    return { action: "allow", reason: "Run Mode set to Full Access" };
  }

  if (config.runMode === "auto_review") {
    if (READ_TOOL_NAMES.has(toolName)) {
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

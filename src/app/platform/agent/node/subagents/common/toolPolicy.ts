/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getToolAccessLevel } from "../../tools/common/toolSafety";

/**
 * VS Code custom-agent tool aliases (`tools: ['read', 'search', 'edit', ...]`).
 * Each alias expands to the concrete registered Ninsor tool names it covers.
 */
export const SUBAGENT_TOOL_ALIASES: Readonly<Record<string, readonly string[]>> = {
  read: [
    "read",
    "readBatch",
    "fsStat",
    "fsTree",
    "fsHash",
    "fsDiff",
    "docRead",
    "viewImage",
    "compareFiles",
    "ls",
    "find",
    "grep",
  ],
  search: [
    "grep",
    "find",
    "ls",
    "codebaseSearch",
    "searchSubagent",
    "codeRank",
    "workspace_repomap",
    "astOutline",
    "astDef",
    "astRefs",
    "astCalls",
    "astFnBody",
    "astTypecheck",
    "astDeadCode",
    "workspaceSymbols",
    "lspDiagnostics",
    "lspDefinition",
    "lspReferences",
    "dtsLookup",
    "toolSearch",
    "skillRead",
    "agentCatalog",
  ],
  edit: [
    "edit",
    "multiEdit",
    "write",
    "apply_patch",
    "astRename",
    "astReplaceSymbolBody",
    "astInsertBeforeSymbol",
    "astInsertAfterSymbol",
    "fsReplaceInFiles",
    "fsCopy",
    "fsMove",
    "fsRenameBatch",
    "fsTrash",
    "dirCreate",
    "codeFormat",
  ],
  execute: ["bash", "powershell", "executionSubagent", "apply_command"],
  shell: ["bash", "powershell", "executionSubagent", "apply_command"],
  terminal: ["bash", "powershell", "executionSubagent", "apply_command"],
  run_commands: ["bash", "powershell", "executionSubagent", "apply_command"],
  web: ["web_search", "web_fetch", "httpProbe", "apiCall", "gqlCall"],
  agent: [
    "multiAgent",
    "batchTask",
    "subRun",
    "subWait",
    "swarmRun",
    "teamSpawn",
    "teamList",
    "teamMessage",
    "teamTasks",
    "teamShutdown",
    "agentCatalog",
  ],
  subagent: [
    "multiAgent",
    "batchTask",
    "subRun",
    "subWait",
    "swarmRun",
    "teamSpawn",
    "teamList",
    "teamMessage",
    "teamTasks",
    "teamShutdown",
    "agentCatalog",
  ],
  todo: ["taskManage", "planSet", "planGet", "taskSet", "taskNote"],
};

/** Tools that spawn more child agents. Child sessions never receive these (no nested delegation by default). */
export const NESTED_SPAWN_TOOLS: ReadonlySet<string> = new Set([
  "multiAgent",
  "batchTask",
  "subRun",
  "swarmRun",
  "swarmWorktree",
  "swarmMerge",
  "teamSpawn",
]);

export interface SubagentToolFilterOptions {
  /** Explicit tool names or VS Code tool aliases allowed for this agent. */
  tools?: readonly string[];
  /** When true, file-mutating (write/destructive) tools are removed. */
  readOnly?: boolean;
  /** Allow child sessions to spawn more subagents (default false). */
  allowNestedSpawn?: boolean;
}

export function expandAgentToolSelection(tools: readonly string[] | undefined): Set<string> {
  const expanded = new Set<string>();
  for (const raw of tools ?? []) {
    const key = String(raw ?? "").trim();
    if (!key || key === "*") continue;
    const alias = SUBAGENT_TOOL_ALIASES[key.toLowerCase()];
    if (alias) {
      for (const name of alias) expanded.add(name);
    } else {
      expanded.add(key);
    }
  }
  return expanded;
}

function isFileMutatingTool(name: string): boolean {
  const access = getToolAccessLevel(name);
  return access === "write" || access === "destructive";
}

/**
 * True only when the selection is explicit and every expanded tool is non-mutating.
 * Unknown tools count as non-read-only (fail closed).
 */
export function isAgentToolSelectionReadOnly(tools: readonly string[] | undefined): boolean {
  if (!tools || tools.length === 0) return false;
  if (tools.some((tool) => String(tool ?? "").trim() === "*")) return false;
  const expanded = expandAgentToolSelection(tools);
  if (expanded.size === 0) return false;
  for (const name of expanded) {
    if (NESTED_SPAWN_TOOLS.has(name)) continue;
    if (getToolAccessLevel(name) !== "readonly") return false;
  }
  return true;
}

/**
 * Filters the model-facing tool list for one child subagent session:
 *  - removes nested spawn tools unless explicitly allowed,
 *  - enforces the preset `tools` allowlist (including VS Code aliases),
 *  - enforces `readOnly` by removing file-mutating tools.
 */
export function filterToolsForSubagent<T extends { name: string }>(
  allTools: readonly T[],
  options: SubagentToolFilterOptions,
): T[] {
  const wildcard = options.tools?.some((tool) => String(tool ?? "").trim() === "*") === true;
  const allowed = options.tools && options.tools.length > 0 && !wildcard
    ? expandAgentToolSelection(options.tools)
    : undefined;
  return allTools.filter((tool) => {
    if (!options.allowNestedSpawn && NESTED_SPAWN_TOOLS.has(tool.name)) return false;
    if (allowed && !allowed.has(tool.name)) return false;
    if (options.readOnly && isFileMutatingTool(tool.name)) return false;
    return true;
  });
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isToolReadonly } from "../toolSafety";

export type AgentExecutionMode = "agent" | "plan" | "debug" | "ask";

export const DOMAIN_PACKS: Readonly<Record<string, readonly string[]>> = {
  fs: ["fsStat", "fsTree", "fsCopy", "fsMove", "fsTrash", "fsRenameBatch", "fsHash", "fsDiff", "compareFiles", "dirCreate", "viewImage", "multiEdit", "zipCreate", "zipExtract", "docRead"],
  ast: ["astOutline", "astDef", "astRefs", "astCalls", "astFnBody", "astRenamePreview", "astRename", "astTypecheck", "astImports", "astDeadCode", "codeFormat", "workspaceSymbols"],
  ide: ["openEditors", "searchResults", "terminalSelection", "terminalLastCommand", "marketplaceSearch", "pluginInstall", "ideCommand"],
  notebook: ["notebookSummary", "notebookCellOutput", "notebookCreate", "notebookEdit", "notebookRunCell"],
  git: ["git_status", "git_diff", "git_log", "scmChanges", "githubRepo", "gitBranches", "gitBranch", "gitSwitch", "gitWorktree", "worktreeRace", "diffReview", "gitStage", "gitCommit", "gitStash", "gitRemote", "gitBlame", "gitSearch", "gitConflicts"],
  terminal: ["bash", "powershell", "ptySpawn", "ptySend", "ptyRead", "ptyList", "ptyKill", "procList", "procKill", "portCheck", "envRead", "bgStart", "bgLogs"],
  toolchain: ["testFind", "testRun", "testFailure", "covRead", "buildRun", "lintCheck", "lintFix", "pkgInfo", "pkgOutdated", "pkgInstall", "pkgAudit", "monoGraph", "taskList", "taskCreate", "taskRun", "taskOutput", "watchStart", "watchStatus", "watchStop", "verifyGate"],
  debug: ["dbgAttach", "dbgBreak", "dbgStep", "dbgStack", "dbgEval", "logTail", "stackParse", "cpuProf", "heapSnap", "httpProbe", "crashBundle", "debugSetup", "debugCleanup"],
  browser: ["browserAgent"],
  data: ["dbSchema", "dbQuery", "dbExec", "cfgQuery", "cfgPatch", "envCheck", "apiCall", "gqlCall", "rxTest", "cronNext", "sshCheck"],
  workflow: ["planSet", "planGet", "submitPlan", "taskSet", "taskWrite", "taskUpdate", "taskComplete", "taskCheck", "todoList", "askQuestions", "setFocus", "switchAgent", "projectSetupInfo", "newWorkspace", "vscodeApiDocs", "artWrite", "artRead", "ckptSave", "ckptDiff", "ckptLoad", "sessExport", "sessFork", "ctxPin"],
  orchestration: ["codeRank", "codebaseSearch", "codeMode", "dtsLookup", "skillRead", "skillWrite", "searchSubagent", "executionSubagent", "subRun", "subWait", "swarmRun", "swarmWorktree", "swarmMerge", "ctxCompact", "verifyGate", "knowledgeManage"],
  web: ["web_search", "web_fetch"],
  memory: ["memory", "memoryResolveUri", "memory_save", "memory_recall", "knowledgeManage", "workspace_diagnostics", "workspace_repomap", "impactAnalysis"],
};

export function normalizeAgentMode(raw: unknown): AgentExecutionMode {
  if (raw === "plan" || raw === "debug" || raw === "ask") return raw;
  return "agent";
}

export function coreToolsForMode(mode: AgentExecutionMode): string[] {
  const shellTool = process.platform === "win32" ? "powershell" : "bash";
  if (mode === "plan") {
    return [
      "read", "grep", "find", "ls",
      "codebaseSearch",
      "planSet", "planGet", "submitPlan", "todoList", "setFocus", "askQuestions",
      "toolSearch",
    ];
  }
  if (mode === "ask") {
    return [
      "read", "grep", "find", "ls",
      "codebaseSearch",
      "setFocus", "askQuestions",
      "toolSearch",
    ];
  }
  if (mode === "debug") {
    return [
      "read", "edit", "multiEdit", "write", shellTool, "grep", "find", "ls",
      "logTail", "stackParse", "dbgAttach", "testFailure", "browserAgent",
      "todoList", "setFocus", "askQuestions", "toolSearch",
    ];
  }
  // Cursor-aligned minimal core toolset (~48% static built-in reduction + zero upfront MCP bloat)
  // combining hybrid search (codebaseSearch + grep/find) with on-demand packs via toolSearch.
  return [
    "read", "edit", "multiEdit", "write", shellTool, "grep", "find", "ls", "codebaseSearch",
    "todoList", "setFocus", "askQuestions", "toolSearch",
  ];
}

export function filterToolsForMode(toolNames: readonly string[], mode: AgentExecutionMode): string[] {
  if (mode === "plan" || mode === "ask") {
    return toolNames.filter((name) => {
      if (mode === "plan" && (name === "planSet" || name === "submitPlan" || name === "taskSet" || name === "taskWrite" || name === "taskUpdate" || name === "taskComplete")) return true;
      return isToolReadonly(name);
    });
  }
  return [...toolNames];
}

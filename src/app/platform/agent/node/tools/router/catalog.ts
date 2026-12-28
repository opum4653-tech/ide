/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isToolReadonly } from "../common/toolSafety";

export type AgentExecutionMode = "agent" | "plan" | "debug" | "ask";

export const DOMAIN_PACKS: Readonly<Record<string, readonly string[]>> = {
  fs: ["readBatch", "fsStat", "fsTree", "fsCopy", "fsMove", "fsTrash", "fsRenameBatch", "fsHash", "fsDiff", "fsReplaceInFiles", "apply_patch", "compareFiles", "dirCreate", "viewImage", "multiEdit", "zipCreate", "zipExtract", "docRead"],
  ast: ["astOutline", "astDef", "astRefs", "astCalls", "astFnBody", "astRenamePreview", "astRename", "astTypecheck", "astImports", "astDeadCode", "astInsertAfterSymbol", "astInsertBeforeSymbol", "astReplaceSymbolBody", "codeFormat", "workspaceSymbols", "lspDiagnostics", "lspDefinition", "lspReferences", "lspRename"],
  ide: ["openEditors", "searchResults", "terminalSelection", "terminalLastCommand", "marketplaceSearch", "pluginInstall", "ideCommand"],
  notebook: ["notebookSummary", "notebookCellOutput", "notebookCreate", "notebookEdit", "notebookRunCell"],
  git: ["git_status", "git_diff", "git_log", "scmChanges", "githubRepo", "gitBranches", "gitBranch", "gitSwitch", "gitWorktree", "gitStage", "gitCommit", "gitStash", "gitRemote", "gitBlame", "gitSearch", "gitConflicts"],
  terminal: ["bash", "powershell", "ptySpawn", "ptySend", "ptyRead", "ptyList", "ptyKill", "procList", "procKill", "portCheck", "envRead", "bgStart", "bgLogs", "monitor"],
  toolchain: ["testFind", "testRun", "testFailure", "covRead", "buildRun", "lintCheck", "lintFix", "pkgInfo", "pkgOutdated", "pkgInstall", "pkgAudit", "monoGraph", "taskList", "taskCreate", "taskRun", "taskOutput", "watchStart", "watchStatus", "watchStop", "verifyGate"],
  debug: ["dbgAttach", "dbgBreak", "dbgStep", "dbgStack", "dbgEval", "logTail", "stackParse", "cpuProf", "heapSnap", "httpProbe", "crashBundle"],
  browser: ["chromeAgent", "externalBrowser"],
  data: ["dbSchema", "dbQuery", "dbExec", "cfgQuery", "cfgPatch", "envCheck", "apiCall", "gqlCall", "rxTest", "cronNext", "sshCheck"],
  workflow: ["planSet", "planGet", "submitPlan", "taskManage", "taskNote", "batchTask", "askQuestions", "setFocus", "switchAgent", "projectSetupInfo", "newWorkspace", "vscodeApiDocs", "artWrite", "artRead", "presentFiles", "inspectRunStatus", "listUploadedFiles", "reviewSkillPackage", "historySearch", "historyRead", "inspectContextBreakdown", "sessionSearch", "projectMemoryList", "projectMemoryRead", "projectMemoryWrite", "projectMemoryEdit", "projectMemoryDelete", "projectOnboard", "sendMessage", "ckptSave", "ckptDiff", "ckptLoad", "sessExport", "sessFork", "ctxPin"],
  orchestration: ["agentCatalog", "multiAgent", "codeRank", "codebaseSearch", "codeMode", "dtsLookup", "skillRead", "skillWrite", "searchSubagent", "executionSubagent", "computerUse", "subRun", "subWait", "swarmRun", "swarmWorktree", "swarmMerge", "ctxCompact", "verifyGate", "knowledgeManage", "multiPerspectiveReview", "teamSpawn", "teamList", "teamMessage", "teamTasks", "teamShutdown"],
  web: ["web_search", "web_fetch"],
  memory: ["memory", "memoryResolveUri", "memory_save", "memory_recall", "knowledgeManage", "workspace_diagnostics", "workspace_repomap", "impactAnalysis"],
  mcp: ["mcpListResources", "mcpReadResource", "mcpListPrompts", "mcpGetPrompt"],
};

export function normalizeAgentMode(raw: unknown): AgentExecutionMode {
  if (raw === "plan" || raw === "debug" || raw === "ask") return raw;
  return "agent";
}

export function coreToolsForMode(mode: AgentExecutionMode): string[] {
  const shellTool = process.platform === "win32" ? "powershell" : "bash";
  if (mode === "plan") {
    return [
      "read", "readBatch", "grep", "find", "ls",
      "codebaseSearch", "workspace_repomap", "searchSubagent", "impactAnalysis", "astOutline",
      "planSet", "planGet", "submitPlan", "taskManage", "artRead", "setFocus", "askQuestions",
      "toolSearch",
    ];
  }
  if (mode === "ask") {
    return [
      "read", "readBatch", "grep", "find", "ls",
      "codebaseSearch", "workspace_repomap", "searchSubagent", "impactAnalysis", "astOutline",
      "setFocus", "askQuestions",
      "toolSearch",
    ];
  }
  if (mode === "debug") {
    return [
      "read", "readBatch", "edit", "multiEdit", "write", shellTool, "grep", "find", "ls",
      "codebaseSearch", "searchSubagent", "impactAnalysis",
      "logTail", "stackParse", "dbgAttach", "testFailure", "chromeAgent", "externalBrowser",
      "taskManage", "artWrite", "artRead", "setFocus", "askQuestions", "toolSearch",
    ];
  }
  // Balanced Cursor-aligned core toolset: keeps static prompt overhead compact while exposing
  // multi-file batch reads and indexed architecture/search tools on Turn 1 (zero toolSearch delay).
  return [
    "read", "readBatch", "edit", "multiEdit", "write", shellTool, "grep", "find", "ls",
    "codebaseSearch", "workspace_repomap", "searchSubagent", "impactAnalysis", "astOutline",
    "taskManage", "artWrite", "artRead", "setFocus", "askQuestions", "toolSearch",
    "agentCatalog", "multiAgent", "chromeAgent", "externalBrowser", "computerUse",
  ];
}

export function filterToolsForMode(toolNames: readonly string[], mode: AgentExecutionMode): string[] {
  if (mode === "plan" || mode === "ask") {
    return toolNames.filter((name) => {
      if (mode === "plan" && (name === "planSet" || name === "submitPlan" || name === "taskManage")) return true;
      return isToolReadonly(name);
    });
  }
  return [...toolNames];
}

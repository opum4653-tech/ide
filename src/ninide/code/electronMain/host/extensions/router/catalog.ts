/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isToolReadonly } from "../toolSafety";

export type AgentExecutionMode = "agent" | "plan" | "debug" | "ask";

export const DOMAIN_PACKS: Readonly<Record<string, readonly string[]>> = {
  fs: ["fsStat", "fsTree", "fsCopy", "fsMove", "fsTrash", "fsRenameBatch", "fsHash", "fsDiff", "multiEdit", "zipCreate", "zipExtract", "docRead"],
  ast: ["astOutline", "astDef", "astRefs", "astCalls", "astFnBody", "astRenamePreview", "astRename", "astTypecheck", "astImports", "astDeadCode", "codeFormat"],
  git: ["git_status", "git_diff", "git_log", "gitBranches", "gitBranch", "gitSwitch", "gitWorktree", "gitStage", "gitCommit", "gitStash", "gitRemote", "gitBlame", "gitSearch", "gitConflicts"],
  terminal: ["ptySpawn", "ptySend", "ptyRead", "ptyList", "ptyKill", "procList", "procKill", "portCheck", "envRead", "bgStart", "bgLogs"],
  toolchain: ["testFind", "testRun", "testFailure", "covRead", "buildRun", "lintCheck", "lintFix", "pkgInfo", "pkgOutdated", "pkgInstall", "pkgAudit", "monoGraph", "verifyGate"],
  debug: ["dbgAttach", "dbgBreak", "dbgStep", "dbgStack", "dbgEval", "logTail", "stackParse", "cpuProf", "heapSnap", "httpProbe", "crashBundle"],
  browser: ["inAppBrowser", "webOpen", "webClick", "webType", "webWait", "webShot", "webDom", "webConsole", "webNet", "webCss", "webA11y", "webDiff"],
  data: ["dbSchema", "dbQuery", "dbExec", "cfgQuery", "cfgPatch", "envCheck", "apiCall", "gqlCall", "rxTest", "cronNext", "sshCheck"],
  workflow: ["planSet", "planGet", "taskSet", "todoList", "artWrite", "artRead", "ckptSave", "ckptDiff", "ckptLoad", "sessExport", "sessFork", "ctxPin"],
  orchestration: ["codeRank", "codebaseSearch", "dtsLookup", "skillRead", "skillWrite", "searchSubagent", "executionSubagent", "subRun", "subWait", "swarmRun", "swarmWorktree", "cronAdd", "cronManage", "ctxCompact", "verifyGate"],
  web: ["web_search", "web_fetch"],
  memory: ["memory_save", "memory_recall", "workspace_diagnostics", "workspace_repomap"],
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
      "fsTree", "fsStat", "astOutline", "astDef", "astRefs", "searchSubagent", "codebaseSearch",
      "web_search", "web_fetch",
      "planSet", "planGet", "taskSet", "todoList",
      "git_status", "git_diff", "git_log", "workspace_repomap", "codeRank",
      "toolSearch",
    ];
  }
  if (mode === "ask") {
    return [
      "read", "grep", "find", "ls",
      "fsTree", "fsStat", "astOutline", "astDef", "astRefs", "docRead", "searchSubagent", "codebaseSearch",
      "web_search", "web_fetch",
      "git_status", "git_diff", "git_log", "workspace_repomap", "codeRank",
      "toolSearch",
    ];
  }
  if (mode === "debug") {
    return [
      "read", "edit", "multiEdit", "write", shellTool, "bash", "grep", "find", "ls",
      "fsTree", "fsStat", "astTypecheck", "astCalls", "astDef", "searchSubagent", "codebaseSearch", "executionSubagent",
      "web_search", "web_fetch", "inAppBrowser",
      "logTail", "stackParse", "dbgAttach", "dbgBreak", "dbgStep", "dbgStack", "dbgEval",
      "testRun", "testFailure", "httpProbe", "crashBundle", "todoList", "toolSearch",
    ];
  }
  return [
    "read", "edit", "multiEdit", "write", shellTool, "bash", "grep", "find", "ls",
    "apply_patch", "fsTree", "fsStat", "astTypecheck", "astDef", "astRefs",
    "searchSubagent", "codebaseSearch", "executionSubagent", "testFailure", "todoList",
    "web_search", "web_fetch", "inAppBrowser",
    "git_status", "git_diff", "git_log", "verifyGate", "toolSearch",
  ];
}

export function filterToolsForMode(toolNames: readonly string[], mode: AgentExecutionMode): string[] {
  if (mode === "plan" || mode === "ask") {
    return toolNames.filter((name) => {
      if (mode === "plan" && (name === "planSet" || name === "taskSet")) return true;
      return isToolReadonly(name);
    });
  }
  return [...toolNames];
}

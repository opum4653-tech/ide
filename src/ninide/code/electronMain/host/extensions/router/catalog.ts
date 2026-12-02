/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isToolReadonly } from "../toolSafety";

export type AgentExecutionMode = "agent" | "plan" | "debug" | "ask";

export const DOMAIN_PACKS: Readonly<Record<string, readonly string[]>> = {
  fs: ["fsStat", "fsTree", "fsCopy", "fsMove", "fsTrash", "fsRenameBatch", "fsHash", "fsDiff", "zipCreate", "zipExtract", "docRead"],
  ast: ["astOutline", "astDef", "astRefs", "astCalls", "astFnBody", "astRenamePreview", "astRename", "astTypecheck", "astImports", "astDeadCode", "codeFormat"],
  git: ["git_status", "git_diff", "git_log", "gitBranches", "gitBranch", "gitSwitch", "gitWorktree", "gitStage", "gitCommit", "gitStash", "gitRemote", "gitBlame", "gitSearch", "gitConflicts"],
  terminal: ["ptySpawn", "ptySend", "ptyRead", "ptyList", "ptyKill", "procList", "procKill", "portCheck", "envRead", "bgStart", "bgLogs"],
  toolchain: ["testFind", "testRun", "covRead", "buildRun", "lintCheck", "lintFix", "pkgInfo", "pkgOutdated", "pkgInstall", "pkgAudit", "monoGraph", "verifyGate"],
  debug: ["dbgAttach", "dbgBreak", "dbgStep", "dbgStack", "dbgEval", "logTail", "stackParse", "cpuProf", "heapSnap", "httpProbe", "crashBundle"],
  browser: ["webOpen", "webClick", "webType", "webWait", "webShot", "webDom", "webConsole", "webNet", "webCss", "webA11y", "webDiff"],
  data: ["dbSchema", "dbQuery", "dbExec", "cfgQuery", "cfgPatch", "envCheck", "apiCall", "gqlCall", "rxTest", "cronNext", "sshCheck"],
  workflow: ["planSet", "planGet", "taskSet", "artWrite", "artRead", "ckptSave", "ckptDiff", "ckptLoad", "sessExport", "sessFork", "ctxPin"],
  orchestration: ["codeRank", "dtsLookup", "skillRead", "skillWrite", "subRun", "subWait", "swarmRun", "swarmWorktree", "cronAdd", "cronManage", "ctxCompact", "verifyGate"],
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
      "fsTree", "astOutline", "astDef", "astRefs",
      "planSet", "planGet", "taskSet",
      "git_status", "git_diff", "workspace_repomap", "codeRank",
      "toolSearch",
    ];
  }
  if (mode === "ask") {
    return [
      "read", "grep", "find", "ls",
      "fsTree", "astOutline", "astDef", "astRefs", "docRead",
      "git_status", "git_diff", "git_log", "workspace_repomap", "codeRank",
      "toolSearch",
    ];
  }
  if (mode === "debug") {
    return [
      "read", "edit", "write", shellTool, "bash", "grep", "find", "ls",
      "fsTree", "astTypecheck", "astCalls", "astDef",
      "logTail", "stackParse", "dbgAttach", "dbgBreak", "dbgStep", "dbgStack", "dbgEval",
      "testRun", "httpProbe", "crashBundle", "toolSearch",
    ];
  }
  return [
    "read", "edit", "write", shellTool, "bash", "grep", "find", "ls",
    "apply_patch", "fsTree", "astTypecheck", "astDef", "astRefs",
    "git_status", "git_diff", "verifyGate", "toolSearch",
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

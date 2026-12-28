/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isAnalyzeToolName } from "@app/agentRpc/stream/agentPhase";
import { isTerminalToolKind } from "../terminalInvocation";
import { isSubagentToolKind } from "./subagent";
import type { ToolCardCategory, ToolLineRange } from "./types";

const KNOWN_EXTENSIONLESS_FILES = new Set([
  "dockerfile",
  "makefile",
  "jenkinsfile",
  "procfile",
  "readme",
  "changelog",
  "license",
  ".gitignore",
]);

const TRAILING_RANGE_RE = /\s*#L(\d+)(?:-L?(\d+))?$/;

export function classifyToolCategory(kind: string): ToolCardCategory {
  const k = (kind || "").trim().toLowerCase();
  if (isTerminalToolKind(k) || k === "executionsubagent") return "terminal";
  if (isSubagentToolKind(k)) return "task";
  if (/^(edit|multiedit|write|write_file|edit_file|multi_edit|apply_patch|create_file|insert_edit|dircreate)$/.test(k) || k.includes("edit") || k.includes("patch")) {
    return "edit";
  }
  if (isAnalyzeToolName(k) || k.startsWith("ast") || k === "lintcheck" || k === "comparefiles") {
    return "analyze";
  }
  if (/^(read_file|read|view|viewimage|list_dir|ls|taskmanage|todolist|taskset|planset|planget|openeditors|searchresults|terminalselection|terminallastcommand|workspacesymbols|scmchanges|githubrepo|git_status|git_diff|git_log|toolsearch)$/.test(k) || k.includes("read") || k.includes("list") || k.startsWith("git_")) {
    return "read";
  }
  if (/^(search|searchsubagent|grep|glob|find|web_search|web_fetch|find_by_name|grep_search)$/.test(k) || k.includes("search") || k.includes("grep") || k.includes("glob")) {
    return "search";
  }
  if (/^(task|subagent|delegate|subrun|swarmrun|browseragent)$/.test(k) || k.startsWith("browser")) return "task";
  return "tool";
}

export function extractLineRangeBounds(raw: Record<string, unknown>, targetFallback = ""): ToolLineRange | undefined {
  const lineRangeObj =
    raw.lineRange && typeof raw.lineRange === "object" && !Array.isArray(raw.lineRange)
      ? (raw.lineRange as Record<string, unknown>)
      : undefined;
  const rawStart =
    typeof raw.startLine === "number"
      ? raw.startLine
      : typeof raw.offset === "number"
        ? raw.offset
        : typeof raw.line === "number"
          ? raw.line
          : typeof lineRangeObj?.startLine === "number"
            ? lineRangeObj.startLine
            : undefined;
  const limit = typeof raw.limit === "number" ? raw.limit : undefined;
  const explicitEnd =
    typeof raw.endLine === "number"
      ? raw.endLine
      : typeof lineRangeObj?.endLine === "number"
        ? lineRangeObj.endLine
        : undefined;

  if (rawStart !== undefined && Number.isFinite(rawStart) && rawStart >= 1) {
    const startLine = Math.floor(rawStart);
    if (explicitEnd !== undefined && Number.isFinite(explicitEnd) && explicitEnd >= startLine) {
      return { startLine, endLine: Math.floor(explicitEnd) };
    }
    if (limit !== undefined && Number.isFinite(limit) && limit > 0) {
      return { startLine, endLine: Math.floor(startLine + limit - 1) };
    }
    return { startLine };
  }

  const m = TRAILING_RANGE_RE.exec(targetFallback.trim());
  if (m) {
    const startLine = parseInt(m[1]!, 10);
    const parsedEnd = m[2] ? parseInt(m[2], 10) : undefined;
    if (Number.isFinite(startLine) && startLine >= 1) {
      return parsedEnd !== undefined && parsedEnd >= startLine
        ? { startLine, endLine: parsedEnd }
        : { startLine };
    }
  }
  return undefined;
}

export function formatLineRangeToken(range?: ToolLineRange): string {
  if (!range || range.startLine < 1) return "";
  if (range.endLine !== undefined && range.endLine >= range.startLine) {
    return `#L${range.startLine}-${range.endLine}`;
  }
  return `#L${range.startLine}`;
}

export function formatLineRangeSuffix(raw: Record<string, unknown>): string {
  const token = formatLineRangeToken(extractLineRangeBounds(raw));
  return token ? ` ${token}` : "";
}

export function stripLineRangeSuffix(target: string): string {
  return target.replace(/\s+#L\d+(?:-L?\d+)?$/, "").replace(/#L\d+(?:-L?\d+)?$/, "").trim();
}

export function isLikelyFilePath(target: string): boolean {
  const normalized = stripLineRangeSuffix(target);
  if (!normalized) return false;
  const basename = (normalized.split(/[\\/]/).pop() || normalized).trim();
  if (!basename) return false;
  if (KNOWN_EXTENSIONLESS_FILES.has(basename.toLowerCase())) return true;
  return /\.[a-z0-9]{1,10}$/i.test(basename);
}

export function basenameShort(rawPath: string): string {
  const cleaned = rawPath.replace(/[\\/]+$/, "").split("#")[0] ?? rawPath;
  const parts = cleaned.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? cleaned;
}

export function truncateLabel(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(1, maxLen - 3)).trimEnd()}...`;
}

export function resolveToolDescriptor(
  kind: string,
  category: ToolCardCategory,
  target: string,
): { officialIconKey?: string; targetPath?: string } {
  const k = (kind || "").trim().toLowerCase();
  const rawPathCandidate = stripLineRangeSuffix(target);
  const targetPath = isLikelyFilePath(rawPathCandidate) ? rawPathCandidate : undefined;

  if (k === "web_fetch" || k === "web_search" || k.includes("web")) return { officialIconKey: "globe" };
  if (isSubagentToolKind(k)) {
    return { officialIconKey: k.startsWith("browser") || k === "chromeagent" || k === "externalbrowser" ? "browser" : "agent" };
  }
  if (k === "memory") return { officialIconKey: "memory" };
  if (k === "askquestions" || k === "ask_questions") return { officialIconKey: "question" };
  if (/^(taskmanage|todolist|taskset|planset|planget|taskcomplete|taskdelete|tasklist)$/.test(k) || k.startsWith("task")) {
    return { officialIconKey: "checklist" };
  }
  if (k.startsWith("notebook")) return { officialIconKey: "notebook", targetPath };
  if (k === "testrun" || k === "run_tests") return { officialIconKey: "beaker", targetPath };
  if (k === "buildrun") return { officialIconKey: "tools", targetPath };
  if (k === "lintcheck") return { officialIconKey: "checklist", targetPath };
  if (k.startsWith("ast")) return { officialIconKey: "symbol", targetPath };
  if (k.startsWith("dbg")) return { officialIconKey: "debug" };
  if (k.startsWith("browser")) return { officialIconKey: "browser" };
  if (k.startsWith("mcp")) return { officialIconKey: "plug" };
  if (k === "scmchanges" || k === "githubrepo" || k.startsWith("git")) return { officialIconKey: "git" };
  if (/^(openeditors|searchresults|terminalselection|terminallastcommand|workspacesymbols|toolsearch)$/.test(k)) {
    return { officialIconKey: "ide" };
  }
  if (k === "viewimage") return { officialIconKey: "image", targetPath };
  if (k === "comparefiles") return { officialIconKey: "diff", targetPath };
  if (k === "dircreate") return { officialIconKey: "folder" };
  if (category === "edit") return { officialIconKey: "edit", targetPath };
  if (category === "read") {
    if (k.includes("list") || k === "ls") return { officialIconKey: "folder" };
    return { officialIconKey: "read", targetPath };
  }
  if (category === "search") return { officialIconKey: "search" };
  if (category === "analyze") return { officialIconKey: "analyze", targetPath };
  return { officialIconKey: undefined, targetPath };
}

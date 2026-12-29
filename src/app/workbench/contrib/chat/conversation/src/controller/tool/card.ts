/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ToolCallView } from "@app/state/sessionStore";
import { normalizeTerminalInvocation } from "../terminalInvocation";
import { isSubagentToolKind, parseSubagentSpec, subagentVerb } from "./subagent";
import {
  basenameShort,
  classifyToolCategory,
  extractLineRangeBounds,
  formatLineRangeSuffix,
  formatLineRangeToken,
  isLikelyFilePath,
  resolveToolDescriptor,
} from "./categories";
import type { ToolCardPresentation } from "./types";

export function extractActionSummaryText(raw: Record<string, unknown>): string {
  const candidate = raw.actionSummary ?? raw.summary;
  if (typeof candidate !== "string") return "";
  return candidate.replace(/\s+/g, " ").trim();
}

export function extractTargetFromRawInput(tc: ToolCallView): string {
  const raw = (tc.rawInput ?? {}) as Record<string, unknown>;
  const actionSummary = extractActionSummaryText(raw);
  const category = classifyToolCategory(tc.kind);

  if (category === "search") {
    const queryVal = raw.pattern ?? raw.query;
    const scopeVal = raw.path ?? raw.directory ?? raw.cwd ?? raw.root;
    const q = typeof queryVal === "string" ? queryVal.trim() : "";
    const s = typeof scopeVal === "string" ? scopeVal.trim() : "";
    if (q && s) return `${q} in ${basenameShort(s)}`;
    if (q) return q;
    if (s) return s;
  }

  const direct =
    raw.url ??
    raw.goal ??
    raw.file_path ??
    raw.path ??
    raw.target_file ??
    raw.filePath ??
    raw.file ??
    raw.symbol ??
    raw.pattern ??
    raw.query ??
    raw.directory ??
    raw.cwd ??
    raw.root ??
    raw.description;
  if (typeof direct === "string" && direct.trim()) {
    const cleanDirect = direct.trim();
    const range = formatLineRangeSuffix(raw);
    return range && !cleanDirect.includes("#L") ? `${cleanDirect}${range}` : cleanDirect;
  }
  if (actionSummary) return actionSummary;
  const title = (tc.title || "").trim();
  const stripped = title.replace(/^(?:Analyze|Inspect|Read|Write|Edit|List|Search|Grep|Glob|Run|Execute)\s+[`'"]?/i, "").replace(/[`'"]$/, "").trim();
  if (stripped && stripped.toLowerCase() !== (tc.kind || "").toLowerCase()) return stripped;
  if (title && title.toLowerCase() !== (tc.kind || "").toLowerCase()) return title;
  return "";
}

export function formatToolCardPresentation(
  tc: ToolCallView,
  nowMs: number = Date.now(),
): ToolCardPresentation {
  const category = classifyToolCategory(tc.kind);
  const k = (tc.kind || "").trim().toLowerCase();
  const isActive = tc.status === "in_progress";
  const isFailed = tc.status === "failed";
  const durationMs =
    !isActive && typeof tc.durationMs === "number" && Number.isFinite(tc.durationMs)
      ? Math.max(0, tc.durationMs)
      : typeof tc.startedAt === "number"
        ? Math.max(0, (typeof tc.completedAt === "number" ? tc.completedAt : nowMs) - tc.startedAt)
        : null;

  if (category === "terminal") {
    const term = normalizeTerminalInvocation(tc, nowMs);
    const termIcon =
      term.language === "powershell"
        ? "terminal-powershell"
        : term.language === "bash"
          ? "terminal-bash"
          : "terminal";
    return {
      category,
      verb: term.isRunning ? "Running" : term.isFailed ? "Command failed" : "Ran",
      target: term.presentedCommand || tc.title || "",
      officialIconKey: termIcon,
      isActive: term.isRunning,
      isFailed: term.isFailed,
      durationMs: term.durationMs,
    };
  }

  const subagentSpec =
    isSubagentToolKind(k) && !k.startsWith("browser") && k !== "chromeagent" && k !== "externalbrowser"
      ? parseSubagentSpec(k, tc.rawInput)
      : null;
  let verb: string;
  switch (category) {
    case "read":
      if (k.includes("list") || k === "ls") {
        verb = isActive ? "Listing" : isFailed ? "Failed to list" : "Listed";
      } else if (k === "git_status") {
        verb = isActive ? "Checking Git status" : isFailed ? "Git status failed" : "Checked Git status";
      } else if (k === "git_diff") {
        verb = isActive ? "Checking Git diff" : isFailed ? "Git diff failed" : "Checked Git diff";
      } else if (k === "git_log") {
        verb = isActive ? "Checking Git history" : isFailed ? "Git history failed" : "Checked Git history";
      } else if (k === "scmchanges" || k === "githubrepo" || k.startsWith("git")) {
        verb = isActive ? "Checking Git" : isFailed ? "Git check failed" : "Checked Git";
      } else if (k === "taskmanage" || k === "todolist" || k === "taskset" || k === "planset" || k === "planget") {
        verb = isActive ? "Updating tasks" : isFailed ? "Task update failed" : "Updated tasks";
      } else {
        verb = isActive ? "Reading" : isFailed ? "Failed to read" : "Read";
      }
      break;
    case "search":
      if (k === "web_fetch") {
        verb = isActive ? "Fetching" : isFailed ? "Fetch failed" : "Fetched";
      } else if (k.includes("web")) {
        verb = isActive ? "Searching the web for" : isFailed ? "Web search failed" : "Searched the web for";
      } else {
        verb = isActive ? "Searching" : isFailed ? "Search failed" : "Searched";
      }
      break;
    case "edit":
      if (k === "write" || k === "write_file" || k === "create_file") {
        verb = isActive ? "Writing" : isFailed ? "Failed to write" : "Wrote";
      } else if (k === "dircreate") {
        verb = isActive ? "Creating folder" : isFailed ? "Folder creation failed" : "Created folder";
      } else {
        verb = isActive ? "Editing" : isFailed ? "Failed to edit" : "Edited";
      }
      break;
    case "analyze":
      if (k === "lintcheck") {
        verb = isActive ? "Linting" : isFailed ? "Lint failed" : "Linted";
      } else if (k === "comparefiles") {
        verb = isActive ? "Comparing" : isFailed ? "Comparison failed" : "Compared";
      } else {
        verb = isActive ? "Analyzing" : isFailed ? "Analysis failed" : "Analyzed";
      }
      break;
    case "task":
      if (k === "browseragent" || k.startsWith("browser")) {
        verb = isActive ? "Running in browser" : isFailed ? "Browser agent failed" : "Completed browser task";
      } else if (isSubagentToolKind(k)) {
        verb = subagentVerb(k, isActive, isFailed);
      } else {
        verb = isActive ? "Delegating" : isFailed ? "Delegation failed" : "Delegated";
      }
      break;
    default:
      if (k === "memory") {
        verb = isActive ? "Updating memory" : isFailed ? "Memory update failed" : "Updated memory";
      } else if (k === "askquestions" || k === "ask_questions") {
        verb = isActive ? "Asking" : isFailed ? "Question failed" : "Asked";
      } else if (k === "testrun" || k === "run_tests") {
        verb = isActive ? "Running tests" : isFailed ? "Tests failed" : "Ran tests";
      } else if (k === "buildrun") {
        verb = isActive ? "Building" : isFailed ? "Build failed" : "Built";
      } else if (k.startsWith("dbg")) {
        verb = isActive ? "Debugging" : isFailed ? "Debug failed" : "Debugged";
      } else {
        verb = isActive ? "Running" : isFailed ? "Failed" : "Ran";
      }
      break;
  }

  const target = subagentSpec?.description || extractTargetFromRawInput(tc);
  const raw = (tc.rawInput ?? {}) as Record<string, unknown>;
  const actionSummary = extractActionSummaryText(raw);
  const presentedTarget =
    actionSummary &&
    !isLikelyFilePath(target) &&
    actionSummary.toLowerCase() !== (tc.kind || "").toLowerCase()
      ? actionSummary
      : target;
  const descriptor = resolveToolDescriptor(tc.kind, category, target);
  const parsedRange = extractLineRangeBounds(raw, target);
  const lineRangeSuffix = descriptor.targetPath ? formatLineRangeToken(parsedRange) || undefined : undefined;
  const displayFileName = descriptor.targetPath ? basenameShort(descriptor.targetPath) : undefined;

  return {
    category,
    verb,
    target: presentedTarget,
    officialIconKey: descriptor.officialIconKey,
    targetPath: isFailed ? undefined : descriptor.targetPath,
    ...(displayFileName ? { displayFileName } : {}),
    ...(lineRangeSuffix ? { lineRangeSuffix } : {}),
    ...(parsedRange ? { startLine: parsedRange.startLine, ...(parsedRange.endLine !== undefined ? { endLine: parsedRange.endLine } : {}) } : {}),
    isActive,
    isFailed,
    durationMs,
  };
}

export function formatToolGroupPresentation(toolCalls: ToolCallView[]): {
  isExplore: boolean;
  isAnalyze: boolean;
  isActive: boolean;
  verb: string;
  target: string;
  finished: number;
  total: number;
} {
  const total = toolCalls.length;
  const finished = toolCalls.filter((t) => t.status !== "in_progress").length;
  const isActive = finished < total;
  const categories = toolCalls.map((t) => classifyToolCategory(t.kind));
  const analyzeCount = categories.filter((c) => c === "analyze").length;
  const readCount = categories.filter((c) => c === "read").length;
  const searchCount = categories.filter((c) => c === "search").length;
  const allInspect = analyzeCount + readCount + searchCount === total;

  if (allInspect && analyzeCount > 0) {
    const parts: string[] = [];
    parts.push(`${analyzeCount} ${analyzeCount === 1 ? "analysis" : "analyses"}`);
    if (readCount > 0) parts.push(`${readCount} ${readCount === 1 ? "file" : "files"}`);
    if (searchCount > 0) parts.push(`${searchCount} ${searchCount === 1 ? "search" : "searches"}`);
    return {
      isExplore: false,
      isAnalyze: true,
      isActive,
      verb: isActive ? "Analyzing" : "Analyzed",
      target: parts.join(", ") || `${total} items`,
      finished,
      total,
    };
  }

  if (allInspect) {
    const parts: string[] = [];
    if (readCount > 0) parts.push(`${readCount} ${readCount === 1 ? "file" : "files"}`);
    if (searchCount > 0) parts.push(`${searchCount} ${searchCount === 1 ? "search" : "searches"}`);
    return {
      isExplore: true,
      isAnalyze: false,
      isActive,
      verb: isActive ? "Exploring" : "Explored",
      target: parts.join(", ") || `${total} items`,
      finished,
      total,
    };
  }

  return {
    isExplore: false,
    isAnalyze: false,
    isActive,
    verb: isActive ? "Running" : "Ran",
    target: `${total} ${total === 1 ? "tool" : "tools"}`,
    finished,
    total,
  };
}

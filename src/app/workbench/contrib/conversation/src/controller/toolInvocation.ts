/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { CommandOutputContent } from "@app/shared-types";
import type { ToolCallView } from "@app/ui-state/session-store";
import { isAnalyzeToolName } from "@app/agent-rpc/stream/agent-phase";

export type ShellLanguage = "bash" | "powershell" | "sh";

export interface NormalizedTerminalInvocation {
  commandLine: string;
  presentedCommand: string;
  cdDirectory?: string;
  language: ShellLanguage;
  outputText: string;
  exitCode?: number;
  durationMs: number | null;
  isRunning: boolean;
  isFailed: boolean;
  isStreamingOutput: boolean;
}

const TERMINAL_TOOL_RE = /^(run_terminal_command|bash|powershell|pwsh|execute_command|shell|terminal|apply_command)$/i;

export function isTerminalToolKind(kind: string): boolean {
  return TERMINAL_TOOL_RE.test((kind || "").trim());
}

/**
 * Unwraps text from agent/tool result payloads (plain string, Pi `{ content: [{ type: "text", text }] }`,
 * `{ stdout, stderr, output }`, or fallback JSON).
 */
export function unwrapToolOutputText(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") {
    const trimmed = value.trim();
    if ((trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        if (parsed && typeof parsed === "object") {
          const extracted = unwrapToolOutputObject(parsed);
          if (extracted !== null) return extracted;
        }
      } catch {
        // treat as plain output text
      }
    }
    return value;
  }
  if (typeof value === "object") {
    const extracted = unwrapToolOutputObject(value);
    if (extracted !== null) return extracted;
    try {
      return JSON.stringify(value, null, 2);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

function unwrapToolOutputObject(obj: unknown): string | null {
  if (!obj || typeof obj !== "object") return null;
  if (Array.isArray(obj)) {
    const parts = obj
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object" && "text" in item && typeof (item as { text?: unknown }).text === "string") {
          return (item as { text: string }).text;
        }
        return "";
      })
      .filter(Boolean);
    return parts.length > 0 ? parts.join("\n") : null;
  }

  const record = obj as Record<string, unknown>;
  if (Array.isArray(record.content)) {
    const text = unwrapToolOutputObject(record.content);
    if (text !== null) return text;
  }
  if (typeof record.output === "string") return record.output;
  if (typeof record.stdout === "string" || typeof record.stderr === "string") {
    const out = typeof record.stdout === "string" ? record.stdout : "";
    const err = typeof record.stderr === "string" ? record.stderr : "";
    return [out, err].filter(Boolean).join(out && err ? "\n" : "");
  }
  if (typeof record.text === "string") return record.text;
  if (typeof record.error === "string") return record.error;
  return null;
}

/**
 * Ports VS Code Copilot Chat's `extractCdPrefix` (`copilotCLITools.ts`): strips redundant
 * leading `cd <dir> &&` / `Set-Location <dir>;` prefixes and exposes the working folder chip.
 */
export function extractCdPrefix(
  commandLine: string,
  language: ShellLanguage,
): { directory: string; command: string } | undefined {
  const isPowershell = language === "powershell";
  const match = commandLine.match(
    isPowershell
      ? /^(?:cd(?: \/d)?|Set-Location(?: -Path)?)\s+(?<dir>"[^"]*"|'[^']*'|[^\s]+)\s*(?:&&|;)\s+(?<suffix>[\s\S]+)$/i
      : /^cd\s+(?<dir>"[^"]*"|'[^']*'|[^\s]+)\s*&&\s*(?<suffix>[\s\S]+)$/,
  );
  const rawDir = match?.groups?.dir;
  const suffix = match?.groups?.suffix;
  if (!rawDir || !suffix) return undefined;
  const cleanedDir =
    (rawDir.startsWith('"') && rawDir.endsWith('"')) || (rawDir.startsWith("'") && rawDir.endsWith("'"))
      ? rawDir.slice(1, -1)
      : rawDir;
  return { directory: cleanedDir, command: suffix.trimStart() };
}

function parseExitCodeFromResult(tc: ToolCallView, rawText: string): { exitCode?: number; cleanedText: string } {
  const raw = (tc.rawInput ?? {}) as Record<string, unknown>;
  let exitCode: number | undefined;
  if (typeof raw.exit_code === "number") exitCode = raw.exit_code;
  else if (typeof raw.exitCode === "number") exitCode = raw.exitCode;

  let cleanedText = rawText;
  const tagMatch = /<exited with exit code (\d+)>\s*$/i.exec(cleanedText);
  if (tagMatch) {
    if (exitCode === undefined) exitCode = parseInt(tagMatch[1], 10);
    cleanedText = cleanedText.slice(0, tagMatch.index).trimEnd();
  } else {
    const lineMatch = /(?:^|\n)(?:exit code|exited with(?: code)?|process exited with code)[:=\s]+(\d+)\s*$/i.exec(cleanedText);
    if (lineMatch) {
      if (exitCode === undefined) exitCode = parseInt(lineMatch[1], 10);
      cleanedText = cleanedText.slice(0, lineMatch.index).trimEnd();
    }
  }

  return { exitCode, cleanedText };
}

function detectShellLanguage(tc: ToolCallView, rawInput: Record<string, unknown>): ShellLanguage {
  const kind = (tc.kind || "").toLowerCase();
  if (kind.includes("powershell") || kind.includes("pwsh")) return "powershell";
  const shellArg = typeof rawInput.shell === "string" ? rawInput.shell.toLowerCase() : "";
  if (shellArg.includes("pwsh") || shellArg.includes("powershell")) return "powershell";
  if (shellArg === "sh") return "sh";
  return "bash";
}

function extractCommandString(tc: ToolCallView, cmdContent?: CommandOutputContent): string {
  if (cmdContent?.command && cmdContent.command.trim()) return cmdContent.command.trim();
  const raw = (tc.rawInput ?? {}) as Record<string, unknown>;
  const candidates = [raw.command, raw.cmd, raw.script, raw.CommandLine, raw.input];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
  }
  if (Array.isArray(raw.commands)) {
    const joined = raw.commands
      .filter((c): c is string => typeof c === "string" && c.trim().length > 0)
      .map((c) => c.trim())
      .join(" && ");
    if (joined) return joined;
  }
  const title = (tc.title || "").trim();
  const prefixed = title.match(/^(?:Execute|Run)\s+[`'"]?(.+?)[`'"]?$/i);
  if (prefixed?.[1] && prefixed[1] !== tc.kind) return prefixed[1];
  if (title && title.toLowerCase() !== tc.kind.toLowerCase()) return title;
  return "";
}

export function normalizeTerminalInvocation(
  tc: ToolCallView,
  nowMs: number = Date.now(),
): NormalizedTerminalInvocation {
  const raw = (tc.rawInput ?? {}) as Record<string, unknown>;
  const cmdContent = tc.content.find((c) => c.type === "command_output") as CommandOutputContent | undefined;
  const textContents = tc.content
    .filter((c): c is { type: "text"; text: string } => c.type === "text" && typeof c.text === "string")
    .map((c) => unwrapToolOutputText(c.text));

  const language = detectShellLanguage(tc, raw);
  const commandLine = extractCommandString(tc, cmdContent);
  const cdPrefix = commandLine ? extractCdPrefix(commandLine, language) : undefined;
  const presentedCommand = cdPrefix?.command || commandLine;
  const cwdFromInput = typeof raw.cwd === "string" && raw.cwd.trim() ? raw.cwd.trim() : undefined;
  const cdDirectory = cdPrefix?.directory ?? cwdFromInput;

  const isRunning = tc.status === "in_progress";
  const partialText = tc.partialResult !== undefined ? unwrapToolOutputText(tc.partialResult) : "";
  const combinedRawOutput = cmdContent?.output
    ? unwrapToolOutputText(cmdContent.output)
    : textContents.join("\n").trimEnd();

  const rawOutput = combinedRawOutput || (tc.partial || isRunning ? partialText : "");
  const { exitCode: parsedExit, cleanedText } = parseExitCodeFromResult(tc, rawOutput);
  const exitCode = parsedExit ?? (tc.status === "completed" ? 0 : undefined);
  const isFailed = tc.status === "failed" || (exitCode !== undefined && exitCode !== 0);

  const durationMs =
    !isRunning && typeof tc.durationMs === "number" && Number.isFinite(tc.durationMs)
      ? Math.max(0, tc.durationMs)
      : !isRunning && typeof raw.duration_ms === "number" && Number.isFinite(raw.duration_ms)
        ? Math.max(0, raw.duration_ms)
        : typeof tc.startedAt === "number"
          ? Math.max(0, (typeof tc.completedAt === "number" ? tc.completedAt : nowMs) - tc.startedAt)
          : null;

  return {
    commandLine,
    presentedCommand,
    cdDirectory,
    language,
    outputText: cleanedText,
    exitCode,
    durationMs,
    isRunning,
    isFailed,
    isStreamingOutput: Boolean(isRunning && (tc.partial || partialText)),
  };
}

export type ToolCardCategory = "terminal" | "read" | "search" | "analyze" | "edit" | "task" | "tool";

export interface ToolCardPresentation {
  category: ToolCardCategory;
  verb: string;
  target: string;
  officialIconKey?: string;
  targetPath?: string;
  isActive: boolean;
  isFailed: boolean;
  durationMs: number | null;
}

export function classifyToolCategory(kind: string): ToolCardCategory {
  const k = (kind || "").trim().toLowerCase();
  if (isTerminalToolKind(k) || k === "executionsubagent") return "terminal";
  if (/^(edit|multiedit|write|write_file|edit_file|multi_edit|apply_patch|create_file|insert_edit|dircreate)$/.test(k) || k.includes("edit") || k.includes("patch")) {
    return "edit";
  }
  if (isAnalyzeToolName(k) || k.startsWith("ast") || k === "lintcheck" || k === "comparefiles") {
    return "analyze";
  }
  if (/^(read_file|read|view|viewimage|list_dir|ls|todolist|taskset|planset|planget|openeditors|searchresults|terminalselection|terminallastcommand|workspacesymbols|scmchanges|githubrepo|git_status|git_diff|git_log|toolsearch)$/.test(k) || k.includes("read") || k.includes("list") || k.startsWith("git_")) {
    return "read";
  }
  if (/^(search|searchsubagent|grep|glob|find|web_search|web_fetch|find_by_name|grep_search)$/.test(k) || k.includes("search") || k.includes("grep") || k.includes("glob")) {
    return "search";
  }
  if (/^(task|subagent|delegate|subrun|swarmrun|browseragent)$/.test(k) || k.startsWith("browser")) return "task";
  return "tool";
}

function formatLineRangeSuffix(raw: Record<string, unknown>): string {
  const offset = typeof raw.offset === "number" ? raw.offset : typeof raw.startLine === "number" ? raw.startLine : undefined;
  const limit = typeof raw.limit === "number" ? raw.limit : undefined;
  const explicitEnd = typeof raw.endLine === "number" ? raw.endLine : undefined;
  if (offset === undefined || !Number.isFinite(offset) || offset < 1) return "";
  if (explicitEnd !== undefined && explicitEnd >= offset) {
    return ` #L${Math.floor(offset)}-${Math.floor(explicitEnd)}`;
  }
  if (limit !== undefined && Number.isFinite(limit) && limit > 0) {
    return ` #L${Math.floor(offset)}-${Math.floor(offset + limit - 1)}`;
  }
  return ` #L${Math.floor(offset)}`;
}

function stripLineRangeSuffix(target: string): string {
  return target.replace(/\s+#L\d+(?:-\d+)?$/, "").trim();
}

function extractActionSummaryText(raw: Record<string, unknown>): string {
  const candidate = raw.actionSummary ?? raw.summary;
  if (typeof candidate !== "string") return "";
  const cleaned = candidate.replace(/\s+/g, " ").trim();
  return cleaned;
}

function extractTargetFromRawInput(tc: ToolCallView): string {
  const raw = (tc.rawInput ?? {}) as Record<string, unknown>;
  const actionSummary = extractActionSummaryText(raw);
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

function isLikelyFilePath(target: string): boolean {
  const normalized = stripLineRangeSuffix(target);
  if (!normalized) return false;
  const basename = (normalized.split(/[\\/]/).pop() || normalized).trim();
  if (!basename) return false;
  if (KNOWN_EXTENSIONLESS_FILES.has(basename.toLowerCase())) return true;
  return /\.[a-z0-9]{1,10}$/i.test(basename);
}

function resolveToolDescriptor(
  kind: string,
  category: ToolCardCategory,
  target: string,
): { officialIconKey?: string; targetPath?: string } {
  const k = (kind || "").trim().toLowerCase();
  const rawPathCandidate = stripLineRangeSuffix(target);
  const targetPath = isLikelyFilePath(rawPathCandidate) ? rawPathCandidate : undefined;

  if (k === "web_fetch" || k === "web_search" || k.includes("web")) {
    return { officialIconKey: "globe" };
  }
  if (k === "memory") {
    return { officialIconKey: "memory" };
  }
  if (k === "askquestions" || k === "ask_questions") {
    return { officialIconKey: "question" };
  }
  if (/^(todolist|taskset|planset|planget|taskcomplete|taskdelete|tasklist)$/.test(k) || k.startsWith("task")) {
    return { officialIconKey: "checklist" };
  }
  if (k.startsWith("notebook")) {
    return { officialIconKey: "notebook", targetPath };
  }
  if (k === "testrun" || k === "run_tests") {
    return { officialIconKey: "beaker", targetPath };
  }
  if (k === "buildrun") {
    return { officialIconKey: "tools", targetPath };
  }
  if (k === "lintcheck") {
    return { officialIconKey: "checklist", targetPath };
  }
  if (k.startsWith("ast")) {
    return { officialIconKey: "symbol", targetPath };
  }
  if (k.startsWith("dbg")) {
    return { officialIconKey: "debug" };
  }
  if (k.startsWith("browser")) {
    return { officialIconKey: "browser" };
  }
  if (k.startsWith("mcp")) {
    return { officialIconKey: "plug" };
  }
  if (k === "scmchanges" || k === "githubrepo" || k.startsWith("git")) {
    return { officialIconKey: "git" };
  }
  if (/^(openeditors|searchresults|terminalselection|terminallastcommand|workspacesymbols|toolsearch)$/.test(k)) {
    return { officialIconKey: "ide" };
  }
  if (k === "viewimage") {
    return { officialIconKey: "image", targetPath };
  }
  if (k === "comparefiles") {
    return { officialIconKey: "diff", targetPath };
  }
  if (k === "dircreate") {
    return { officialIconKey: "folder" };
  }
  if (category === "edit") {
    return { officialIconKey: "edit", targetPath };
  }
  if (category === "read") {
    if (k.includes("list") || k === "ls") {
      return { officialIconKey: "folder" };
    }
    return { officialIconKey: "read", targetPath };
  }
  if (category === "search") {
    return { officialIconKey: "search" };
  }
  if (category === "analyze") {
    return { officialIconKey: "analyze", targetPath };
  }
  return { officialIconKey: undefined, targetPath };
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
      } else if (k === "todolist" || k === "taskset" || k === "planset" || k === "planget") {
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

  const target = extractTargetFromRawInput(tc);
  const raw = (tc.rawInput ?? {}) as Record<string, unknown>;
  const actionSummary = extractActionSummaryText(raw);
  const presentedTarget =
    actionSummary &&
    !isLikelyFilePath(target) &&
    actionSummary.toLowerCase() !== (tc.kind || "").toLowerCase()
      ? actionSummary
      : target;
  const descriptor = resolveToolDescriptor(tc.kind, category, target);

  return {
    category,
    verb,
    target: presentedTarget,
    officialIconKey: descriptor.officialIconKey,
    targetPath: descriptor.targetPath,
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

export interface ActivityGroupPresentation {
  isExplore: boolean;
  isAnalyze: boolean;
  isActive: boolean;
  verb: string;
  target: string;
  detailSummary: string;
  failedCount: number;
  showProgressRatio: boolean;
  finished: number;
  total: number;
  elapsedMs: number | null;
}

export interface ActivityGroupPartLike {
  kind: string;
  text?: string;
}

export interface ActivityGroupTiming {
  startedAt?: number;
  completedAt?: number;
}

export function formatCompactElapsed(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return "";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const totalSec = Math.floor(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  const remSec = totalSec % 60;
  return remSec === 0 ? `${mins}m` : `${mins}m ${remSec}s`;
}

function extractLiveThoughtPreview(parts?: readonly ActivityGroupPartLike[]): string {
  if (!parts || parts.length === 0) return "";
  for (let i = parts.length - 1; i >= 0; i--) {
    const part = parts[i];
    if (!part || part.kind !== "thought" || typeof part.text !== "string") continue;
    const lines = part.text
      .split(/\r?\n/)
      .map((l) => l.replace(/^[#>*\-\s`]+/, "").replace(/[`*_]+/g, "").trim())
      .filter(Boolean);
    const chosen = lines[lines.length - 1] ?? "";
    if (!chosen) continue;
    return chosen.length > 88 ? `${chosen.slice(0, 85)}...` : chosen;
  }
  return "";
}

function summarizeCategoryCounts(toolCalls: readonly ToolCallView[]): string {
  const counts = new Map<string, number>();
  for (const tc of toolCalls) {
    const cat = classifyToolCategory(tc.kind);
    counts.set(cat, (counts.get(cat) ?? 0) + 1);
  }
  const phrases: string[] = [];
  for (const [cat, count] of counts.entries()) {
    switch (cat) {
      case "terminal":
        phrases.push(`ran ${count} ${count === 1 ? "command" : "commands"}`);
        break;
      case "read":
        phrases.push(`read ${count} ${count === 1 ? "file" : "files"}`);
        break;
      case "search":
        phrases.push(`searched ${count} ${count === 1 ? "pattern" : "patterns"}`);
        break;
      case "analyze":
        phrases.push(`analyzed ${count} ${count === 1 ? "target" : "targets"}`);
        break;
      case "edit":
        phrases.push(`edited ${count} ${count === 1 ? "file" : "files"}`);
        break;
      case "task":
        phrases.push(`delegated ${count} ${count === 1 ? "task" : "tasks"}`);
        break;
      default:
        phrases.push(`ran ${count} ${count === 1 ? "tool" : "tools"}`);
        break;
    }
  }
  return phrases.join(", ");
}

function computeGroupElapsedMs(
  toolCalls: readonly ToolCallView[],
  nowMs = Date.now(),
  timing?: ActivityGroupTiming,
): number | null {
  let minStart = Infinity;
  let maxEnd = -Infinity;
  let anyActive = false;
  let summedDurationMs = 0;
  let hasExplicitDuration = false;
  for (const tc of toolCalls) {
    if (tc.status === "in_progress") anyActive = true;
    if (typeof tc.durationMs === "number" && Number.isFinite(tc.durationMs) && tc.durationMs >= 0) {
      summedDurationMs += tc.durationMs;
      hasExplicitDuration = true;
    }
    if (typeof tc.startedAt === "number") {
      if (tc.startedAt < minStart) minStart = tc.startedAt;
      if (typeof tc.completedAt === "number" && tc.completedAt > maxEnd) maxEnd = tc.completedAt;
      else if (tc.status === "in_progress") anyActive = true;
    }
  }
  const hasToolStart = Number.isFinite(minStart);
  if (
    typeof timing?.startedAt === "number" &&
    Number.isFinite(timing.startedAt) &&
    (!hasToolStart || (minStart >= 1_000_000_000_000 && timing.startedAt < minStart))
  ) {
    minStart = timing.startedAt;
  }
  if (!Number.isFinite(minStart)) {
    return hasExplicitDuration ? Math.max(0, summedDurationMs) : null;
  }
  const settledEndCandidate =
    typeof timing?.completedAt === "number" &&
    Number.isFinite(timing.completedAt) &&
    (!Number.isFinite(maxEnd) || (maxEnd >= 1_000_000_000_000 && timing.completedAt > maxEnd))
      ? timing.completedAt
      : maxEnd;
  const end = anyActive || !Number.isFinite(settledEndCandidate) ? nowMs : settledEndCandidate;
  const wallMs = Math.max(0, end - minStart);
  if (!anyActive && hasExplicitDuration && wallMs < summedDurationMs) {
    return summedDurationMs;
  }
  return wallMs;
}

function baseNameShort(rawPath: string): string {
  const cleaned = rawPath.replace(/[\\/]+$/, "").split("#")[0] ?? rawPath;
  const parts = cleaned.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? cleaned;
}

function truncateLabel(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(1, maxLen - 3)).trimEnd()}...`;
}

function isGitToolOrCommand(tc: ToolCallView): boolean {
  const k = (tc.kind || "").toLowerCase();
  if (k.startsWith("git_") || k === "gitstatus" || k === "gitdiff" || k === "gitlog") return true;
  if (!isTerminalToolKind(tc.kind)) return false;
  const cmd = extractCommandString(tc).trim().toLowerCase();
  return /^(?:git\s+|gh\s+)/.test(cmd);
}

function classifyShellIntent(cmd: string): "test" | "build" | "git" | "inspect" | "other" {
  const lower = cmd.toLowerCase();
  if (/\b(vitest|jest|pytest|phpunit|artisan test|cargo test|go test|test)\b/.test(lower)) return "test";
  if (/\b(tsc|typecheck|vite build|build|eslint|lint)\b/.test(lower)) return "build";
  if (/^\s*git\b/.test(lower)) return "git";
  if (/^(ls|dir|cat|sed|head|tail|find|grep|rg|select-string|get-childitem|get-content)\b/.test(lower)) return "inspect";
  return "other";
}

function summarizeUniqueSettledActivity(
  toolCalls: readonly ToolCallView[],
  nowMs: number,
  liveThought: string,
  capitalizedFallback: string,
): { verb: string; target: string } {
  const total = toolCalls.length;
  if (total === 0) {
    if (liveThought) {
      return { verb: `Thought · ${truncateLabel(liveThought, 44)}`, target: "" };
    }
    return { verb: "Thought", target: "" };
  }

  if (total === 1) {
    const single = formatToolCardPresentation(toolCalls[0]!, nowMs);
    return {
      verb: single.verb,
      target: single.target ? truncateLabel(single.target, 48) : "",
    };
  }

  if (toolCalls.every(isGitToolOrCommand)) {
    const kinds = toolCalls
      .map((t) => `${t.kind} ${isTerminalToolKind(t.kind) ? extractCommandString(t) : extractTargetFromRawInput(t)}`.toLowerCase());
    const hasDiff = kinds.some((s) => s.includes("diff"));
    const hasStatus = kinds.some((s) => s.includes("status"));
    const hasLog = kinds.some((s) => s.includes("log") || s.includes("history"));
    if (hasDiff && hasStatus) return { verb: "Reviewed Git status & diff", target: "" };
    if (hasDiff && hasLog) return { verb: "Reviewed Git diff & history", target: "" };
    if (hasDiff) return { verb: "Reviewed Git changes", target: "" };
    return { verb: `Checked ${total} Git operations`, target: "" };
  }

  const readNames: string[] = [];
  const searchTerms: string[] = [];
  const editNames: string[] = [];
  const analyzeNames: string[] = [];
  const shellCmds: string[] = [];
  let webCount = 0;
  let taskCount = 0;

  for (const tc of toolCalls) {
    const cat = classifyToolCategory(tc.kind);
    const target = extractTargetFromRawInput(tc);
    const k = (tc.kind || "").toLowerCase();
    if (cat === "read") {
      if (target) {
        const bn = baseNameShort(target);
        if (bn && !readNames.includes(bn)) readNames.push(bn);
      }
    } else if (cat === "search") {
      if (target) {
        const shortQ = truncateLabel(target, 28);
        if (shortQ && !searchTerms.includes(shortQ)) searchTerms.push(shortQ);
      }
    } else if (cat === "edit") {
      if (target) {
        const bn = baseNameShort(target);
        if (bn && !editNames.includes(bn)) editNames.push(bn);
      }
    } else if (cat === "analyze") {
      if (target) {
        const bn = baseNameShort(target);
        if (bn && !analyzeNames.includes(bn)) analyzeNames.push(bn);
      }
    } else if (cat === "terminal") {
      const cmd = extractCommandString(tc);
      if (cmd) shellCmds.push(cmd);
    } else if (k.includes("web") || k.includes("fetch") || k.includes("browser")) {
      webCount += 1;
    } else if (cat === "task") {
      taskCount += 1;
    }
  }

  const readCount = toolCalls.filter((tc) => classifyToolCategory(tc.kind) === "read").length;
  const searchCount = toolCalls.filter((tc) => classifyToolCategory(tc.kind) === "search").length;
  const editCount = toolCalls.filter((tc) => classifyToolCategory(tc.kind) === "edit").length;
  const analyzeCount = toolCalls.filter((tc) => classifyToolCategory(tc.kind) === "analyze").length;
  const terminalCount = toolCalls.filter((tc) => classifyToolCategory(tc.kind) === "terminal").length;

  if (editCount > 0) {
    const firstEdit = editNames[0];
    const editLabel = firstEdit
      ? (editCount === 1 ? `Edited ${firstEdit}` : `Edited ${firstEdit} +${editCount - 1} more`)
      : `Updated ${editCount} ${editCount === 1 ? "file" : "files"}`;
    if (terminalCount > 0) {
      return { verb: `${editLabel} & ran ${terminalCount} ${terminalCount === 1 ? "check" : "checks"}`, target: "" };
    }
    return { verb: editLabel, target: "" };
  }

  if (readCount === total) {
    if (readNames.length === 1) return { verb: `Read ${readNames[0]}`, target: `${total} sections` };
    if (readNames.length === 2) {
      const joined = `${readNames[0]} & ${readNames[1]}`;
      return joined.length <= 44
        ? { verb: `Read ${joined}`, target: "" }
        : { verb: `Read ${readNames[0]} +1 more`, target: "" };
    }
    if (readNames.length >= 3) {
      return { verb: `Read ${readNames[0]} +${readNames.length - 1} more`, target: "" };
    }
    return { verb: `Read ${readCount} files`, target: "" };
  }

  if (searchCount === total) {
    if (searchTerms.length === 1) return { verb: `Searched ${searchTerms[0]}`, target: "" };
    if (searchTerms.length >= 2) {
      return { verb: `Searched ${truncateLabel(searchTerms[0]!, 22)} +${searchTerms.length - 1} more`, target: "" };
    }
    return { verb: `Ran ${searchCount} searches`, target: "" };
  }

  if (analyzeCount === total) {
    if (analyzeNames.length >= 1) {
      return {
        verb: analyzeNames.length === 1
          ? `Analyzed ${analyzeNames[0]}`
          : `Analyzed ${analyzeNames[0]} +${analyzeNames.length - 1} more`,
        target: "",
      };
    }
    return { verb: `Analyzed ${analyzeCount} targets`, target: "" };
  }

  if (readCount + searchCount + analyzeCount === total) {
    if (searchTerms[0] && readCount > 0) {
      return { verb: `Searched ${truncateLabel(searchTerms[0], 20)} & read ${readCount} ${readCount === 1 ? "file" : "files"}`, target: "" };
    }
    if (readNames[0]) {
      return { verb: `Explored ${readNames[0]} +${total - 1} more`, target: "" };
    }
    return { verb: `Explored ${total} codebase items`, target: "" };
  }

  if (terminalCount === total) {
    const intents = new Set(shellCmds.map(classifyShellIntent));
    if (intents.has("test") && intents.has("build")) return { verb: "Ran tests & build checks", target: "" };
    if (intents.has("test")) return { verb: `Ran test checks (${total})`, target: "" };
    if (intents.has("build")) return { verb: `Built & verified (${total})`, target: "" };
    const firstCmd = shellCmds[0] ? truncateLabel(shellCmds[0], 26) : "";
    return firstCmd
      ? { verb: `Ran ${firstCmd} +${total - 1} more`, target: "" }
      : { verb: `Executed ${total} commands`, target: "" };
  }

  if ((readCount > 0 || searchCount > 0 || analyzeCount > 0) && terminalCount > 0) {
    const inspectNoun = readNames[0] && readCount === 1 && searchCount === 0
      ? `Checked ${readNames[0]}`
      : readCount > 0
        ? `Inspected ${readCount} ${readCount === 1 ? "file" : "files"}`
        : `Searched codebase`;
    const intents = new Set(shellCmds.map(classifyShellIntent));
    const cmdNoun = intents.has("git")
      ? "Git diffs"
      : intents.has("test")
        ? "tests"
        : `${terminalCount} ${terminalCount === 1 ? "command" : "commands"}`;
    return { verb: `${inspectNoun} & ran ${cmdNoun}`, target: "" };
  }

  if (webCount > 0) {
    return { verb: `Checked ${webCount} web ${webCount === 1 ? "resource" : "resources"}`, target: "" };
  }

  if (taskCount > 0) {
    return { verb: `Delegated ${taskCount} ${taskCount === 1 ? "task" : "tasks"}`, target: "" };
  }

  return { verb: capitalizedFallback || `Completed ${total} steps`, target: "" };
}

/**
 * Formats an activity group header:
 * - Running/active: clean shimmering live focus/action phrase + live elapsed timer (and step ratio when queued).
 * - Settled: unique, context-specific summary describing what actually happened (never generic `"Worked"` x N)
 *   paired cleanly with exact duration beside `>`.
 */
export function formatActivityGroupPresentation(
  toolCalls: readonly ToolCallView[],
  isGroupLive = false,
  parts?: readonly ActivityGroupPartLike[],
  nowMs = Date.now(),
  activeFocus?: string,
  timing?: ActivityGroupTiming,
): ActivityGroupPresentation {
  const total = toolCalls.length;
  const finished = toolCalls.filter((t) => t.status !== "in_progress").length;
  const failedCount = toolCalls.filter((t) => t.status === "failed").length;
  const hasActiveTool = finished < total;
  const isActive = hasActiveTool || isGroupLive;
  const liveThought = extractLiveThoughtPreview(parts);
  const cleanFocus = typeof activeFocus === "string" ? activeFocus.replace(/\s+/g, " ").trim() : "";
  const elapsedMs = computeGroupElapsedMs(toolCalls, nowMs, timing);
  const categorySummary = summarizeCategoryCounts(toolCalls);
  const capitalizedSummary = categorySummary
    ? categorySummary.charAt(0).toUpperCase() + categorySummary.slice(1)
    : "";

  if (total === 0) {
    const settledElapsed = formatCompactElapsed(elapsedMs);
    const settledThought = summarizeUniqueSettledActivity(toolCalls, nowMs, liveThought, capitalizedSummary);
    return {
      isExplore: false,
      isAnalyze: false,
      isActive,
      verb: isActive
        ? (cleanFocus || "Thinking")
        : (settledElapsed ? `Thought for ${settledElapsed}` : settledThought.verb),
      target: isActive ? (cleanFocus ? "" : liveThought) : "",
      detailSummary: liveThought,
      failedCount: 0,
      showProgressRatio: false,
      finished: 0,
      total: 0,
      elapsedMs,
    };
  }

  if (isActive) {
    const running = toolCalls.find((tc) => tc.status === "in_progress");
    if (running) {
      const liveCard = formatToolCardPresentation(running, nowMs);
      return {
        isExplore: liveCard.category === "read" || liveCard.category === "search",
        isAnalyze: liveCard.category === "analyze",
        isActive: true,
        verb: cleanFocus || liveCard.verb,
        target: cleanFocus ? "" : (liveCard.target || (total > 1 ? `${total} steps` : "")),
        detailSummary: capitalizedSummary,
        failedCount,
        showProgressRatio: finished < total,
        finished,
        total,
        elapsedMs,
      };
    }
    if (cleanFocus) {
      return {
        isExplore: false,
        isAnalyze: false,
        isActive: true,
        verb: cleanFocus,
        target: "",
        detailSummary: capitalizedSummary,
        failedCount,
        showProgressRatio: false,
        finished,
        total,
        elapsedMs,
      };
    }
    if (liveThought) {
      return {
        isExplore: false,
        isAnalyze: false,
        isActive: true,
        verb: "Thinking",
        target: liveThought,
        detailSummary: capitalizedSummary,
        failedCount,
        showProgressRatio: false,
        finished,
        total,
        elapsedMs,
      };
    }
    const capitalized = capitalizedSummary || "Thinking";
    const splitAt = capitalized.indexOf(" ");
    return {
      isExplore: false,
      isAnalyze: false,
      isActive: true,
      verb: splitAt > 0 ? capitalized.slice(0, splitAt) : capitalized,
      target: splitAt > 0 ? capitalized.slice(splitAt + 1) : "",
      detailSummary: capitalizedSummary,
      failedCount,
      showProgressRatio: false,
      finished,
      total,
      elapsedMs,
    };
  }

  const base = formatToolGroupPresentation([...toolCalls]);
  const settledUnique = summarizeUniqueSettledActivity(toolCalls, nowMs, liveThought, capitalizedSummary);
  return {
    isExplore: base.isExplore,
    isAnalyze: base.isAnalyze,
    isActive: false,
    verb: settledUnique.verb,
    target: failedCount > 0 ? `${failedCount} failed` : settledUnique.target,
    detailSummary: capitalizedSummary,
    failedCount,
    showProgressRatio: false,
    finished,
    total,
    elapsedMs,
  };
}

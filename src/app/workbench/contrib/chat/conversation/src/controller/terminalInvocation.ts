/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { CommandOutputContent } from "@app/sharedTypes";
import type { ToolCallView } from "@app/state/sessionStore";

export type ShellLanguage = "bash" | "powershell" | "sh";

export interface NormalizedTerminalInvocation {
  commandLine: string;
  presentedCommand: string;
  cdDirectory?: string;
  language: ShellLanguage;
  outputText: string;
  exitCode?: number;
  ptySessionId?: string;
  fullOutputPath?: string;
  durationMs: number | null;
  isRunning: boolean;
  isFailed: boolean;
  isStreamingOutput: boolean;
}

const TERMINAL_TOOL_RE = /^(run_terminal_command|bash|powershell|pwsh|execute_command|shell|terminal|apply_command|ptySpawn|ptySend|ptyRead|bgStart)$/i;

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

export function extractCommandString(tc: ToolCallView, cmdContent?: CommandOutputContent): string {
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
  const cdDirectory = cdPrefix?.directory ?? cmdContent?.cwd ?? cwdFromInput;
  const ptySessionId =
    cmdContent?.ptySessionId ??
    (typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : undefined);
  const fullOutputPath = cmdContent?.fullOutputPath;

  const isRunning = tc.status === "in_progress";
  const partialText = tc.partialResult !== undefined ? unwrapToolOutputText(tc.partialResult) : "";
  const combinedRawOutput = cmdContent?.output
    ? unwrapToolOutputText(cmdContent.output)
    : textContents.join("\n").trimEnd();

  const rawOutput = combinedRawOutput || (tc.partial || isRunning ? partialText : "");
  const { exitCode: parsedExit, cleanedText } = parseExitCodeFromResult(tc, rawOutput);
  const exitCode = cmdContent?.exitCode ?? parsedExit ?? (tc.status === "completed" ? 0 : undefined);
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
    ptySessionId,
    fullOutputPath,
    durationMs,
    isRunning,
    isFailed,
    isStreamingOutput: Boolean(isRunning && (tc.partial || partialText)),
  };
}

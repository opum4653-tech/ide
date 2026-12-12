/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isAbsolute, resolve } from "node:path";
import { formatPatch, structuredPatch, type StructuredPatchHunk } from "diff";

export interface DiffHunkLine {
  kind: "add" | "del" | "context";
  oldLine?: number;
  newLine?: number;
  text: string;
}

export interface DiffHunkEntry {
  old: { start: number; lines: string[] };
  new: { start: number; lines: string[] };
  lines?: DiffHunkLine[];
}

export interface DiffContentEntry {
  type: "diff";
  diff: {
    path: string;
    old: string;
    new: string;
    hunks?: DiffHunkEntry[];
    patch?: string;
    added?: number;
    removed?: number;
    isNew?: boolean;
    firstChangedLine?: number;
  };
}

export interface BeforeFileSnapshot {
  path: string;
  exists: boolean;
  content: string | null;
}

export interface RawDiffInput {
  path: string;
  old: string;
  new: string;
  isNew?: boolean;
}

const MAX_INLINE_TEXT_CHARS = 120_000;
const DEFAULT_CONTEXT_LINES = 3;

const EDIT_TOOL_NAMES = new Set([
  "edit",
  "edit_file",
  "multiedit",
  "multi_edit",
  "write",
  "write_file",
  "create_file",
  "insert_edit",
  "apply_patch",
  "astrename",
  "astimports",
  "codeformat",
]);

export function isFileMutationToolName(toolName: string): boolean {
  const k = (toolName || "").trim().toLowerCase();
  return EDIT_TOOL_NAMES.has(k);
}

export function parseUnifiedPatchToHunks(patch: string): {
  hunks: DiffHunkEntry[];
  added: number;
  removed: number;
  firstChangedLine?: number;
} {
  if (!patch) return { hunks: [], added: 0, removed: 0 };
  const rawLines = patch.replace(/\r\n/g, "\n").split("\n");
  const hunks: DiffHunkEntry[] = [];
  let current: DiffHunkEntry | null = null;
  let oldLine = 0;
  let newLine = 0;
  let added = 0;
  let removed = 0;
  let firstChangedLine: number | undefined;

  for (const raw of rawLines) {
    if (
      raw.startsWith("===") ||
      raw.startsWith("--- ") ||
      raw.startsWith("+++ ") ||
      raw.startsWith("diff --git") ||
      raw.startsWith("index ")
    ) {
      continue;
    }
    const header = raw.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (header) {
      oldLine = Number.parseInt(header[1] ?? "1", 10);
      newLine = Number.parseInt(header[2] ?? "1", 10);
      current = {
        old: { start: oldLine, lines: [] },
        new: { start: newLine, lines: [] },
        lines: [],
      };
      hunks.push(current);
      continue;
    }
    if (!current) continue;
    if (raw.startsWith("\\ No newline at end of file")) continue;
    if (raw.startsWith("+")) {
      const text = raw.slice(1);
      if (firstChangedLine === undefined) firstChangedLine = newLine;
      current.new.lines.push(text);
      current.lines!.push({ kind: "add", newLine, text });
      newLine += 1;
      added += 1;
    } else if (raw.startsWith("-")) {
      const text = raw.slice(1);
      if (firstChangedLine === undefined) firstChangedLine = newLine;
      current.old.lines.push(text);
      current.lines!.push({ kind: "del", oldLine, text });
      oldLine += 1;
      removed += 1;
    } else if (raw.startsWith(" ") || raw === "") {
      const text = raw.startsWith(" ") ? raw.slice(1) : raw;
      current.lines!.push({ kind: "context", oldLine, newLine, text });
      oldLine += 1;
      newLine += 1;
    }
  }

  return { hunks, added, removed, firstChangedLine };
}

function normalizeLfText(text: string): string {
  return text ? text.replace(/\r\n/g, "\n").replace(/\r/g, "\n") : "";
}

function structuredHunkToDiffEntry(hunk: StructuredPatchHunk): {
  entry: DiffHunkEntry;
  added: number;
  removed: number;
  firstChangedLine?: number;
} {
  let oldLine = hunk.oldStart;
  let newLine = hunk.newStart;
  let added = 0;
  let removed = 0;
  let firstChangedLine: number | undefined;
  const hunkOldLines: string[] = [];
  const hunkNewLines: string[] = [];
  const lines: DiffHunkLine[] = [];

  for (const raw of hunk.lines) {
    if (raw.startsWith("\\")) continue;
    const text = raw.slice(1);
    if (raw.startsWith("+")) {
      if (firstChangedLine === undefined) firstChangedLine = newLine;
      hunkNewLines.push(text);
      lines.push({ kind: "add", newLine, text });
      newLine += 1;
      added += 1;
    } else if (raw.startsWith("-")) {
      if (firstChangedLine === undefined) firstChangedLine = oldLine;
      hunkOldLines.push(text);
      lines.push({ kind: "del", oldLine, text });
      oldLine += 1;
      removed += 1;
    } else {
      lines.push({ kind: "context", oldLine, newLine, text });
      oldLine += 1;
      newLine += 1;
    }
  }

  return {
    entry: {
      old: { start: hunk.oldStart, lines: hunkOldLines },
      new: { start: hunk.newStart, lines: hunkNewLines },
      lines,
    },
    added,
    removed,
    firstChangedLine,
  };
}

export function buildUnifiedDiffData(
  filePath: string,
  oldText: string,
  newText: string,
  contextLines = DEFAULT_CONTEXT_LINES,
): {
  patch: string;
  hunks: DiffHunkEntry[];
  added: number;
  removed: number;
  firstChangedLine?: number;
} {
  const normOld = normalizeLfText(oldText);
  const normNew = normalizeLfText(newText);
  if (normOld === normNew) {
    return { patch: "", hunks: [], added: 0, removed: 0 };
  }

  const structured = structuredPatch(filePath, filePath, normOld, normNew, undefined, undefined, {
    context: contextLines,
  });
  if (structured.hunks.length === 0) {
    return { patch: "", hunks: [], added: 0, removed: 0 };
  }

  const hunks: DiffHunkEntry[] = [];
  let added = 0;
  let removed = 0;
  let firstChangedLine: number | undefined;

  for (const hunk of structured.hunks) {
    const converted = structuredHunkToDiffEntry(hunk);
    hunks.push(converted.entry);
    added += converted.added;
    removed += converted.removed;
    if (firstChangedLine === undefined && converted.firstChangedLine !== undefined) {
      firstChangedLine = converted.firstChangedLine;
    }
  }

  return {
    patch: formatPatch(structured).trimEnd(),
    hunks,
    added,
    removed,
    firstChangedLine,
  };
}

function normalizeResolvedPath(rawPath: string, cwd: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) return trimmed;
  return isAbsolute(trimmed) ? resolve(trimmed) : resolve(cwd, trimmed);
}

function makeDiffContent(
  path: string,
  oldText: string,
  newText: string,
  options?: { isNew?: boolean; patch?: string; firstChangedLine?: number },
): DiffContentEntry {
  const built = options?.patch
    ? parseUnifiedPatchToHunks(options.patch)
    : buildUnifiedDiffData(path, oldText, newText);
  const inlineAllowed = oldText.length + newText.length <= MAX_INLINE_TEXT_CHARS;

  return {
    type: "diff",
    diff: {
      path,
      old: inlineAllowed ? oldText : "",
      new: inlineAllowed ? newText : "",
      ...(built.hunks.length > 0 ? { hunks: built.hunks } : {}),
      ...(options?.patch ?? (built as { patch?: string }).patch
        ? { patch: options?.patch ?? (built as { patch?: string }).patch }
        : {}),
      added: built.added,
      removed: built.removed,
      ...(options?.isNew !== undefined ? { isNew: options.isNew } : {}),
      ...(options?.firstChangedLine !== undefined
        ? { firstChangedLine: options.firstChangedLine }
        : built.firstChangedLine !== undefined
          ? { firstChangedLine: built.firstChangedLine }
          : {}),
    },
  };
}

export function buildToolDiffContents(params: {
  toolName: string;
  args: unknown;
  result: unknown;
  cwd: string;
  beforeSnapshots?: readonly BeforeFileSnapshot[];
}): DiffContentEntry[] {
  const { toolName, args, result, cwd, beforeSnapshots = [] } = params;
  if (!isFileMutationToolName(toolName)) return [];

  const resultRecord =
    result && typeof result === "object" ? (result as Record<string, unknown>) : undefined;
  const details =
    resultRecord?.details && typeof resultRecord.details === "object"
      ? (resultRecord.details as Record<string, unknown>)
      : undefined;

  if (details && Array.isArray(details.diffs)) {
    const out: DiffContentEntry[] = [];
    for (const item of details.diffs as unknown[]) {
      if (!item || typeof item !== "object") continue;
      const entry = item as Partial<RawDiffInput>;
      if (typeof entry.path !== "string" || !entry.path) continue;
      const absPath = normalizeResolvedPath(entry.path, cwd);
      const oldText = typeof entry.old === "string" ? entry.old : "";
      const newText = typeof entry.new === "string" ? entry.new : "";
      if (oldText === newText) continue;
      out.push(makeDiffContent(absPath, oldText, newText, { isNew: entry.isNew }));
    }
    if (out.length > 0) return out;
  }

  const argsRecord = args && typeof args === "object" ? (args as Record<string, unknown>) : {};
  const rawPath =
    typeof details?.file === "string"
      ? details.file
      : typeof argsRecord.path === "string"
        ? argsRecord.path
        : typeof argsRecord.file_path === "string"
          ? argsRecord.file_path
          : typeof argsRecord.file === "string"
            ? argsRecord.file
            : "";

  const absPath = rawPath ? normalizeResolvedPath(rawPath, cwd) : "";

  if (details && typeof details.patch === "string" && details.patch.trim()) {
    const firstChanged =
      typeof details.firstChangedLine === "number" ? details.firstChangedLine : undefined;
    const snap = absPath
      ? beforeSnapshots.find((s) => resolve(s.path) === absPath)
      : undefined;
    return [
      makeDiffContent(
        absPath || rawPath || "(unknown)",
        snap?.exists && typeof snap.content === "string" ? snap.content : "",
        "",
        {
          patch: details.patch,
          isNew: snap ? !snap.exists : false,
          firstChangedLine: firstChanged,
        },
      ),
    ];
  }

  const toolKey = toolName.trim().toLowerCase();
  if ((toolKey === "write" || toolKey === "write_file" || toolKey === "create_file") && absPath) {
    const newText = typeof argsRecord.content === "string" ? argsRecord.content : "";
    const snap = beforeSnapshots.find((s) => resolve(s.path) === absPath);
    const existed = snap ? snap.exists : false;
    const oldText = existed && typeof snap?.content === "string" ? snap.content : "";
    return [makeDiffContent(absPath, oldText, newText, { isNew: !existed })];
  }

  if (toolKey === "apply_patch" && absPath && typeof argsRecord.patch === "string") {
    return [makeDiffContent(absPath, "", "", { patch: argsRecord.patch })];
  }

  return [];
}

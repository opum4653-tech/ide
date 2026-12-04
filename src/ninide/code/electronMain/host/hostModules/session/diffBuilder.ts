/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isAbsolute, resolve } from "node:path";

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
const MAX_LCS_MATRIX_CELLS = 1_500_000;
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

function splitLinesLf(text: string): string[] {
  if (!text) return [];
  const norm = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = norm.split("\n");
  if (lines.length > 1 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  return lines;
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

function computeLineOps(
  oldSlice: readonly string[],
  newSlice: readonly string[],
  oldOffset: number,
  newOffset: number,
): DiffHunkLine[] {
  const n = oldSlice.length;
  const m = newSlice.length;
  if (n === 0 && m === 0) return [];

  if (n === 0) {
    return newSlice.map((text, idx) => ({
      kind: "add" as const,
      newLine: newOffset + idx + 1,
      text,
    }));
  }
  if (m === 0) {
    return oldSlice.map((text, idx) => ({
      kind: "del" as const,
      oldLine: oldOffset + idx + 1,
      text,
    }));
  }

  if (n * m > MAX_LCS_MATRIX_CELLS) {
    const out: DiffHunkLine[] = [];
    for (let i = 0; i < n; i += 1) {
      out.push({ kind: "del", oldLine: oldOffset + i + 1, text: oldSlice[i]! });
    }
    for (let j = 0; j < m; j += 1) {
      out.push({ kind: "add", newLine: newOffset + j + 1, text: newSlice[j]! });
    }
    return out;
  }

  const dp = new Int32Array((n + 1) * (m + 1));
  const cols = m + 1;
  for (let i = 1; i <= n; i += 1) {
    const rowOff = i * cols;
    const prevOff = (i - 1) * cols;
    const oLine = oldSlice[i - 1]!;
    for (let j = 1; j <= m; j += 1) {
      if (oLine === newSlice[j - 1]!) {
        dp[rowOff + j] = dp[prevOff + j - 1]! + 1;
      } else {
        const up = dp[prevOff + j]!;
        const left = dp[rowOff + j - 1]!;
        dp[rowOff + j] = up >= left ? up : left;
      }
    }
  }

  const reversed: DiffHunkLine[] = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && oldSlice[i - 1] === newSlice[j - 1]) {
      reversed.push({
        kind: "context",
        oldLine: oldOffset + i,
        newLine: newOffset + j,
        text: oldSlice[i - 1]!,
      });
      i -= 1;
      j -= 1;
    } else if (j > 0 && (i === 0 || dp[i * cols + (j - 1)]! >= dp[(i - 1) * cols + j]!)) {
      reversed.push({
        kind: "add",
        newLine: newOffset + j,
        text: newSlice[j - 1]!,
      });
      j -= 1;
    } else {
      reversed.push({
        kind: "del",
        oldLine: oldOffset + i,
        text: oldSlice[i - 1]!,
      });
      i -= 1;
    }
  }
  reversed.reverse();
  return reversed;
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
  const oldLines = splitLinesLf(oldText);
  const newLines = splitLinesLf(newText);

  let prefix = 0;
  const minLen = Math.min(oldLines.length, newLines.length);
  while (prefix < minLen && oldLines[prefix] === newLines[prefix]) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const midOld = oldLines.slice(prefix, oldLines.length - suffix);
  const midNew = newLines.slice(prefix, newLines.length - suffix);
  const ops = computeLineOps(midOld, midNew, prefix, prefix);

  if (ops.length === 0) {
    return { patch: "", hunks: [], added: 0, removed: 0 };
  }

  const allLines: DiffHunkLine[] = [];
  const leadContextStart = Math.max(0, prefix - contextLines);
  for (let i = leadContextStart; i < prefix; i += 1) {
    allLines.push({
      kind: "context",
      oldLine: i + 1,
      newLine: i + 1,
      text: oldLines[i]!,
    });
  }
  for (const op of ops) {
    allLines.push(op);
  }
  const suffixStart = oldLines.length - suffix;
  const newSuffixStart = newLines.length - suffix;
  const tailContextCount = Math.min(contextLines, suffix);
  for (let i = 0; i < tailContextCount; i += 1) {
    allLines.push({
      kind: "context",
      oldLine: suffixStart + i + 1,
      newLine: newSuffixStart + i + 1,
      text: oldLines[suffixStart + i]!,
    });
  }

  const kept = new Array<boolean>(allLines.length).fill(false);
  for (let k = 0; k < allLines.length; k += 1) {
    if (allLines[k]!.kind !== "context") {
      for (let c = Math.max(0, k - contextLines); c <= Math.min(allLines.length - 1, k + contextLines); c += 1) {
        kept[c] = true;
      }
    }
  }

  const hunks: DiffHunkEntry[] = [];
  let added = 0;
  let removed = 0;
  let firstChangedLine: number | undefined;
  let idx = 0;
  while (idx < allLines.length) {
    if (!kept[idx]) {
      idx += 1;
      continue;
    }
    const startIdx = idx;
    while (idx < allLines.length && kept[idx]) {
      idx += 1;
    }
    const slice = allLines.slice(startIdx, idx);
    const firstOld = slice.find((l) => l.oldLine !== undefined)?.oldLine ?? 1;
    const firstNew = slice.find((l) => l.newLine !== undefined)?.newLine ?? 1;
    const hunkOldLines: string[] = [];
    const hunkNewLines: string[] = [];
    for (const item of slice) {
      if (item.kind === "del") {
        hunkOldLines.push(item.text);
        removed += 1;
        if (firstChangedLine === undefined && item.oldLine !== undefined) {
          firstChangedLine = item.oldLine;
        }
      } else if (item.kind === "add") {
        hunkNewLines.push(item.text);
        added += 1;
        if (firstChangedLine === undefined && item.newLine !== undefined) {
          firstChangedLine = item.newLine;
        }
      }
    }
    hunks.push({
      old: { start: firstOld, lines: hunkOldLines },
      new: { start: firstNew, lines: hunkNewLines },
      lines: slice,
    });
  }

  const patchRows: string[] = [`--- ${filePath}`, `+++ ${filePath}`];
  for (const h of hunks) {
    const lines = h.lines ?? [];
    const oldCount = lines.filter((l) => l.kind !== "add").length;
    const newCount = lines.filter((l) => l.kind !== "del").length;
    patchRows.push(`@@ -${h.old.start},${oldCount} +${h.new.start},${newCount} @@`);
    for (const l of lines) {
      const prefixChar = l.kind === "add" ? "+" : l.kind === "del" ? "-" : " ";
      patchRows.push(`${prefixChar}${l.text}`);
    }
  }

  return {
    patch: patchRows.join("\n"),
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

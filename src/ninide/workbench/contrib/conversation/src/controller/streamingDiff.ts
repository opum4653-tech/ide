/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { parseJSON } from "partial-json";
import type { DiffContent } from "@ninide/shared-types";
import type { ToolCallView } from "@ninide/ui-state/session-store";
import {
  computeUnifiedDiff,
  hunksToUnifiedLines,
  parsePatchToDiffLines,
  summarizeDiff,
  type DiffLine,
} from "@ninide/platform/files/unified-diff";

export interface InlineDiffEntry {
  path: string;
  basename: string;
  lines: DiffLine[];
  added: number;
  removed: number;
  firstChangedLine?: number;
  isNew?: boolean;
  isStreaming: boolean;
  rawCodeText?: string;
}

const EDIT_TOOL_SET = new Set([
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

export function isEditDiffToolKind(kind: string): boolean {
  const k = (kind || "").trim().toLowerCase();
  return EDIT_TOOL_SET.has(k);
}

export function basenameOfPath(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/");
  const idx = normalized.lastIndexOf("/");
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

function parseStreamingArguments(tc: ToolCallView): Record<string, unknown> {
  const candidate = tc.partial && tc.partialResult !== undefined ? tc.partialResult : tc.rawInput;
  if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
    return candidate as Record<string, unknown>;
  }
  if (tc.rawInput && typeof tc.rawInput === "object" && !Array.isArray(tc.rawInput)) {
    return tc.rawInput as Record<string, unknown>;
  }
  if (typeof candidate === "string") {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      try {
        const partial = parseJSON(candidate) as unknown;
        if (partial && typeof partial === "object" && !Array.isArray(partial)) {
          return partial as Record<string, unknown>;
        }
      } catch {
        return {};
      }
    }
  }
  return {};
}

function linesFromDiffContent(diff: DiffContent["diff"]): {
  lines: DiffLine[];
  added: number;
  removed: number;
} {
  let lines: DiffLine[] = [];
  if (diff.patch && diff.patch.trim()) {
    lines = parsePatchToDiffLines(diff.patch);
  }
  if (lines.length === 0 && diff.hunks && diff.hunks.length > 0) {
    lines = hunksToUnifiedLines(diff.hunks);
  }
  if (lines.length === 0 && (diff.old || diff.new)) {
    const oldText = diff.old ?? "";
    const newText = diff.new ?? "";
    if (!oldText && newText) {
      lines = newText.replace(/\r\n/g, "\n").split("\n").map((text, idx) => ({
        kind: "add" as const,
        newLine: idx + 1,
        text,
      }));
    } else if (oldText.length + newText.length <= 160_000) {
      lines = computeUnifiedDiff(oldText, newText, 3);
    }
  }
  const summary = summarizeDiff(lines);
  return {
    lines,
    added: typeof diff.added === "number" ? diff.added : summary.added,
    removed: typeof diff.removed === "number" ? diff.removed : summary.removed,
  };
}

function extractEntriesFromStreamingArgs(tc: ToolCallView): InlineDiffEntry[] {
  const raw = parseStreamingArguments(tc);
  const k = (tc.kind || "").trim().toLowerCase();
  const entriesByPath = new Map<string, { lines: DiffLine[]; isNew?: boolean }>();

  const defaultPath =
    typeof raw.path === "string"
      ? raw.path
      : typeof raw.file_path === "string"
        ? raw.file_path
        : typeof raw.file === "string"
          ? raw.file
          : typeof raw.target_file === "string"
            ? raw.target_file
            : "";

  const pushReplacement = (targetPath: string, oldText: string, newText: string) => {
    const existing = entriesByPath.get(targetPath) ?? { lines: [] as DiffLine[], isNew: false };
    if (existing.lines.length > 0) existing.lines.push({ kind: "hunk", text: "···" });
    const nextLines =
      oldText || newText
        ? computeUnifiedDiff(oldText, newText, 2)
        : [];
    existing.lines.push(...nextLines);
    entriesByPath.set(targetPath, existing);
  };

  if (Array.isArray(raw.edits) && raw.edits.length > 0) {
    for (const item of raw.edits) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const targetPath = typeof rec.path === "string" && rec.path ? rec.path : defaultPath;
      const oldText = typeof rec.oldText === "string" ? rec.oldText : typeof rec.old_text === "string" ? rec.old_text : "";
      const newText = typeof rec.newText === "string" ? rec.newText : typeof rec.new_text === "string" ? rec.new_text : "";
      if (targetPath && (oldText || newText)) {
        pushReplacement(targetPath, oldText, newText);
      }
    }
  } else if (typeof raw.patch === "string" && defaultPath) {
    const parsed = parsePatchToDiffLines(raw.patch);
    entriesByPath.set(defaultPath, { lines: parsed, isNew: false });
  } else if ((k === "write" || k === "write_file" || k === "create_file") && defaultPath) {
    const content = typeof raw.content === "string" ? raw.content : "";
    const lines: DiffLine[] = content
      ? content.replace(/\r\n/g, "\n").split("\n").map((text, i) => ({
          kind: "add" as const,
          newLine: i + 1,
          text,
        }))
      : [];
    entriesByPath.set(defaultPath, { lines, isNew: true });
  } else if (defaultPath && (typeof raw.oldText === "string" || typeof raw.newText === "string")) {
    pushReplacement(
      defaultPath,
      typeof raw.oldText === "string" ? raw.oldText : "",
      typeof raw.newText === "string" ? raw.newText : "",
    );
  } else if (defaultPath) {
    entriesByPath.set(defaultPath, { lines: [], isNew: k === "write" || k === "create_file" });
  }

  const out: InlineDiffEntry[] = [];
  for (const [filePath, item] of entriesByPath.entries()) {
    const stats = summarizeDiff(item.lines);
    const firstChanged = item.lines.find((l) => l.kind === "add" || l.kind === "del");
    out.push({
      path: filePath,
      basename: basenameOfPath(filePath),
      lines: item.lines,
      added: stats.added,
      removed: stats.removed,
      firstChangedLine: firstChanged?.newLine ?? firstChanged?.oldLine,
      isNew: item.isNew,
      isStreaming: true,
      rawCodeText: item.lines.map((l) => l.text).join("\n"),
    });
  }
  return out;
}

export function extractInlineDiffEntries(tc: ToolCallView): InlineDiffEntry[] {
  const diffContents = (tc.content ?? []).filter(
    (c): c is DiffContent => Boolean(c && c.type === "diff" && c.diff),
  );
  if (diffContents.length > 0) {
    return diffContents.map((dc) => {
      const { lines, added, removed } = linesFromDiffContent(dc.diff);
      const firstChanged =
        dc.diff.firstChangedLine ??
        lines.find((l) => l.kind === "add" || l.kind === "del")?.newLine ??
        lines.find((l) => l.kind === "add" || l.kind === "del")?.oldLine;
      return {
        path: dc.diff.path || "(unknown)",
        basename: basenameOfPath(dc.diff.path || "(unknown)"),
        lines,
        added,
        removed,
        firstChangedLine: firstChanged,
        isNew: dc.diff.isNew,
        isStreaming: tc.status === "in_progress",
        rawCodeText: dc.diff.patch || dc.diff.new || lines.map((l) => l.text).join("\n"),
      };
    });
  }

  if (tc.status === "in_progress") {
    return extractEntriesFromStreamingArgs(tc);
  }

  if (isEditDiffToolKind(tc.kind) && tc.status === "completed") {
    const preview = extractEntriesFromStreamingArgs(tc);
    return preview.map((entry) => ({ ...entry, isStreaming: false }));
  }

  return [];
}

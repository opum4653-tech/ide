/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { structuredPatch } from "diff";

export type DiffLineKind = "add" | "del" | "context" | "hunk";

export interface DiffLine {
  kind: DiffLineKind;
   
  oldLine?: number;
   
  newLine?: number;
   
  text: string;
}

export interface UnifiedDiffResult {
  lines: DiffLine[];
   
  added: number;
  removed: number;
  context: number;
   
  path?: string;
}

const MAX_PATCH_EDIT_LENGTH = 600;

interface CommonAffix {
  oldLines: string[];
  newLines: string[];
  prefix: number;
  suffix: number;
}

function measureCommonAffix(oldText: string, newText: string): CommonAffix {
  const oldLines = oldText ? oldText.split("\n") : [];
  const newLines = newText ? newText.split("\n") : [];
  const n = oldLines.length;
  const m = newLines.length;
  const minLen = Math.min(n, m);
  let prefix = 0;
  while (prefix < minLen && oldLines[prefix] === newLines[prefix]) prefix++;
  let suffix = 0;
  while (suffix < minLen - prefix && oldLines[n - 1 - suffix] === newLines[m - 1 - suffix]) suffix++;
  return { oldLines, newLines, prefix, suffix };
}

function computeFallbackPrefixSuffixDiff(
  affix: CommonAffix,
  contextLines: number,
): DiffLine[] {
  const { oldLines, newLines, prefix, suffix } = affix;
  const n = oldLines.length;
  const m = newLines.length;

  const out: DiffLine[] = [];
  const ctxBeforeStart = Math.max(0, prefix - contextLines);
  for (let i = ctxBeforeStart; i < prefix; i++) {
    out.push({ kind: "context", oldLine: i + 1, newLine: i + 1, text: oldLines[i]! });
  }
  for (let i = prefix; i < n - suffix; i++) {
    out.push({ kind: "del", oldLine: i + 1, text: oldLines[i]! });
  }
  for (let j = prefix; j < m - suffix; j++) {
    out.push({ kind: "add", newLine: j + 1, text: newLines[j]! });
  }
  const ctxAfterCount = Math.min(suffix, contextLines);
  for (let s = 0; s < ctxAfterCount; s++) {
    const oldIdx = n - suffix + s;
    const newIdx = m - suffix + s;
    out.push({ kind: "context", oldLine: oldIdx + 1, newLine: newIdx + 1, text: oldLines[oldIdx]! });
  }
  return out;
}

/**
 * Compute a line-level unified diff powered by the standard `diff` package (`structuredPatch`),
 * falling back cleanly to O(N) prefix/suffix framing before Myers exceeds `MAX_PATCH_EDIT_LENGTH`.
 *
 * @param oldText Original text
 * @param newText Updated text
 * @param contextLines Number of context lines (default 3)
 */
export function computeUnifiedDiff(
  oldText: string,
  newText: string,
  contextLines = 3,
): DiffLine[] {
  if (!oldText && !newText) return [];
  const normalizedOld = oldText.replace(/\r\n/g, "\n");
  const normalizedNew = newText.replace(/\r\n/g, "\n");
  if (normalizedOld === normalizedNew) {
    return normalizedOld.split("\n").map((text, idx) => ({
      kind: "context",
      oldLine: idx + 1,
      newLine: idx + 1,
      text,
    }));
  }

  const affix = measureCommonAffix(normalizedOld, normalizedNew);
  const remOld = affix.oldLines.length - affix.prefix - affix.suffix;
  const remNew = affix.newLines.length - affix.prefix - affix.suffix;
  if (remOld + remNew > MAX_PATCH_EDIT_LENGTH) {
    return computeFallbackPrefixSuffixDiff(affix, contextLines);
  }

  const patchOld = normalizedOld && !normalizedOld.endsWith("\n") ? `${normalizedOld}\n` : normalizedOld;
  const patchNew = normalizedNew && !normalizedNew.endsWith("\n") ? `${normalizedNew}\n` : normalizedNew;
  const patch = structuredPatch("a", "a", patchOld, patchNew, "", "", {
    context: contextLines,
    maxEditLength: MAX_PATCH_EDIT_LENGTH,
  });

  if (!patch) {
    return computeFallbackPrefixSuffixDiff(affix, contextLines);
  }

  const result: DiffLine[] = [];
  for (let idx = 0; idx < patch.hunks.length; idx++) {
    const hunk = patch.hunks[idx]!;
    if (idx > 0) {
      result.push({ kind: "hunk", text: "···" });
    }
    let oldLine = hunk.oldStart;
    let newLine = hunk.newStart;
    for (const raw of hunk.lines) {
      if (raw.startsWith("\\ No newline")) continue;
      if (raw.startsWith("-")) {
        result.push({ kind: "del", oldLine, text: raw.slice(1) });
        oldLine += 1;
      } else if (raw.startsWith("+")) {
        result.push({ kind: "add", newLine, text: raw.slice(1) });
        newLine += 1;
      } else {
        result.push({ kind: "context", oldLine, newLine, text: raw.startsWith(" ") ? raw.slice(1) : raw });
        oldLine += 1;
        newLine += 1;
      }
    }
  }
  return result;
}

export function summarizeDiff(lines: DiffLine[]): { added: number; removed: number; context: number } {
  let added = 0, removed = 0, context = 0;
  for (const l of lines) {
    if (l.kind === "add") added++;
    else if (l.kind === "del") removed++;
    else if (l.kind === "context") context++;
  }
  return { added, removed, context };
}

export function parsePatchToDiffLines(patch: string): DiffLine[] {
  if (!patch) return [];
  const rawLines = patch.replace(/\r\n/g, "\n").split("\n");
  const out: DiffLine[] = [];
  let oldLine = 0;
  let newLine = 0;
  let inHunk = false;

  for (const raw of rawLines) {
    if (raw.startsWith("--- ") || raw.startsWith("+++ ") || raw.startsWith("diff --git") || raw.startsWith("index ")) {
      continue;
    }
    const hunkMatch = raw.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunkMatch) {
      if (inHunk && out.length > 0 && out[out.length - 1]?.kind !== "hunk") {
        out.push({ kind: "hunk", text: "···" });
      }
      oldLine = Number.parseInt(hunkMatch[1] ?? "1", 10);
      newLine = Number.parseInt(hunkMatch[2] ?? "1", 10);
      inHunk = true;
      continue;
    }
    if (!inHunk) continue;
    if (raw.startsWith("\\ No newline at end of file")) continue;
    if (raw.startsWith("+")) {
      out.push({ kind: "add", newLine, text: raw.slice(1) });
      newLine += 1;
    } else if (raw.startsWith("-")) {
      out.push({ kind: "del", oldLine, text: raw.slice(1) });
      oldLine += 1;
    } else if (raw.startsWith(" ") || raw === "") {
      out.push({ kind: "context", oldLine, newLine, text: raw.startsWith(" ") ? raw.slice(1) : raw });
      oldLine += 1;
      newLine += 1;
    }
  }
  return out;
}

export function hunksToUnifiedLines(
  hunks: Array<{
    old: { start: number; lines: string[] };
    new: { start: number; lines: string[] };
    lines?: Array<{
      kind: "add" | "del" | "context";
      oldLine?: number;
      newLine?: number;
      text: string;
    }>;
  }>,
): DiffLine[] {
  const result: DiffLine[] = [];
  for (let idx = 0; idx < hunks.length; idx += 1) {
    const h = hunks[idx]!;
    if (idx > 0) {
      result.push({ kind: "hunk", text: "···" });
    }
    if (Array.isArray(h.lines) && h.lines.length > 0) {
      for (const item of h.lines) {
        result.push({
          kind: item.kind,
          ...(item.oldLine !== undefined ? { oldLine: item.oldLine } : {}),
          ...(item.newLine !== undefined ? { newLine: item.newLine } : {}),
          text: item.text,
        });
      }
      continue;
    }
    for (let i = 0; i < h.old.lines.length; i++) {
      result.push({ kind: "del", oldLine: h.old.start + i, text: h.old.lines[i]! });
    }
    for (let i = 0; i < h.new.lines.length; i++) {
      result.push({ kind: "add", newLine: h.new.start + i, text: h.new.lines[i]! });
    }
  }
  return result;
}

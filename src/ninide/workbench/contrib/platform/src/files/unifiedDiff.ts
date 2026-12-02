/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type DiffLineKind = "add" | "del" | "context";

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

/**
 * Compute a line-level diff between two strings (simplified Myers diff algorithm).
 * Returns lines annotated with added/removed/context markers.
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
   
  const oldLines = oldText ? oldText.split("\n") : [];
  const newLines = newText ? newText.split("\n") : [];

  const n = oldLines.length;
  const m = newLines.length;

  if (n === 0 && m === 0) return [];

  const dp: number[][] = [];
  for (let ii = 0; ii <= n; ii++) dp.push(new Array(m + 1).fill(0));
  for (let ii = 1; ii <= n; ii++) {
    for (let jj = 1; jj <= m; jj++) {
      if (oldLines[ii - 1] === newLines[jj - 1]) {
        dp[ii][jj] = dp[ii - 1][jj - 1] + 1;
      } else {
        dp[ii][jj] = Math.max(dp[ii - 1][jj], dp[ii][jj - 1]);
      }
    }
  }

  let i = n, j = m;
  const temp: DiffLine[] = [];
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && oldLines[i - 1] === newLines[j - 1]) {
      temp.push({ kind: "context", oldLine: i, newLine: j, text: oldLines[i - 1] });
      i--; j--;
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      temp.push({ kind: "add", newLine: j, text: newLines[j - 1] });
      j--;
    } else {
      temp.push({ kind: "del", oldLine: i, text: oldLines[i - 1] });
      i--;
    }
  }
  temp.reverse();

  if (temp.every((l) => l.kind === "context")) return temp;

  const kept = new Array(temp.length).fill(false);
  for (let k = 0; k < temp.length; k++) {
    if (temp[k].kind !== "context") {
      for (let c = Math.max(0, k - contextLines); c <= Math.min(temp.length - 1, k + contextLines); c++) {
        kept[c] = true;
      }
    }
  }

  const result: DiffLine[] = [];
  for (let k = 0; k < temp.length; k++) {
    if (kept[k]) result.push(temp[k]);
  }
  return result;
}

export function summarizeDiff(lines: DiffLine[]): { added: number; removed: number; context: number } {
  let added = 0, removed = 0, context = 0;
  for (const l of lines) {
    if (l.kind === "add") added++;
    else if (l.kind === "del") removed++;
    else context++;
  }
  return { added, removed, context };
}

export function hunksToUnifiedLines(
  hunks: Array<{
    old: { start: number; lines: string[] };
    new: { start: number; lines: string[] };
  }>,
): DiffLine[] {
  const result: DiffLine[] = [];
  for (const h of hunks) {
     
    for (let i = 0; i < h.old.lines.length; i++) {
      result.push({ kind: "del", oldLine: h.old.start + i, text: h.old.lines[i] });
    }
     
    for (let i = 0; i < h.new.lines.length; i++) {
      result.push({ kind: "add", newLine: h.new.start + i, text: h.new.lines[i] });
    }
  }
  return result;
}

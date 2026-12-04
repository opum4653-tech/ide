/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Deterministic edit-healing utilities inspired by VS Code Copilot Chat (`editFileHealing.tsx`):
 * handles Windows `\r\n` vs `\n` EOL mismatches, trailing line whitespace drift, and accidental
 * over-escaping without risking ambiguous multi-match corruptions.
 */

export type MatchStrategy = "exact" | "eol" | "trimmedLines";

export interface HealedReplacementResult {
  matched: boolean;
  ambiguous: boolean;
  occurrences: number;
  strategy?: MatchStrategy;
  updatedContent?: string;
}

export function detectLineEnding(text: string): "\r\n" | "\n" {
  return text.includes("\r\n") ? "\r\n" : "\n";
}

function normalizeEol(text: string, eol: "\r\n" | "\n"): string {
  return text.replace(/\r\n/g, "\n").replace(/\n/g, eol);
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let pos = 0;
  while ((pos = haystack.indexOf(needle, pos)) !== -1) {
    count += 1;
    pos += needle.length;
  }
  return count;
}

function tryTrimmedLineMatch(
  content: string,
  oldString: string,
  newString: string,
  eol: "\r\n" | "\n",
): HealedReplacementResult | null {
  const normContent = normalizeEol(content, "\n");
  const normOld = normalizeEol(oldString, "\n");
  const contentLines = normContent.split("\n");
  const oldLines = normOld.split("\n");
  if (oldLines.length === 0) return null;

  const trimmedOld = oldLines.map((l) => l.trimEnd());
  const matchIndices: number[] = [];

  for (let i = 0; i <= contentLines.length - trimmedOld.length; i += 1) {
    let allMatch = true;
    for (let j = 0; j < trimmedOld.length; j += 1) {
      if (contentLines[i + j]!.trimEnd() !== trimmedOld[j]) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) matchIndices.push(i);
  }

  if (matchIndices.length === 0) return null;
  if (matchIndices.length > 1) {
    return { matched: false, ambiguous: true, occurrences: matchIndices.length };
  }

  const start = matchIndices[0]!;
  const normNewLines = normalizeEol(newString, "\n").split("\n");
  const nextLines = [
    ...contentLines.slice(0, start),
    ...normNewLines,
    ...contentLines.slice(start + trimmedOld.length),
  ];
  return {
    matched: true,
    ambiguous: false,
    occurrences: 1,
    strategy: "trimmedLines",
    updatedContent: normalizeEol(nextLines.join("\n"), eol),
  };
}

export function applyHealedReplace(
  currentContent: string,
  oldString: string,
  newString: string,
): HealedReplacementResult {
  if (!oldString) {
    return { matched: false, ambiguous: false, occurrences: 0 };
  }

  const originalEol = detectLineEnding(currentContent);

  // 1. Exact verbatim match
  const exactCount = countOccurrences(currentContent, oldString);
  if (exactCount === 1) {
    const idx = currentContent.indexOf(oldString);
    return {
      matched: true,
      ambiguous: false,
      occurrences: 1,
      strategy: "exact",
      updatedContent:
        currentContent.slice(0, idx) +
        normalizeEol(newString, originalEol) +
        currentContent.slice(idx + oldString.length),
    };
  }
  if (exactCount > 1) {
    return { matched: false, ambiguous: true, occurrences: exactCount };
  }

  // 2. Normalized EOL match (\r\n vs \n)
  const normContent = normalizeEol(currentContent, "\n");
  const normOld = normalizeEol(oldString, "\n");
  const eolCount = countOccurrences(normContent, normOld);
  if (eolCount === 1) {
    const idx = normContent.indexOf(normOld);
    const updatedNorm =
      normContent.slice(0, idx) +
      normalizeEol(newString, "\n") +
      normContent.slice(idx + normOld.length);
    return {
      matched: true,
      ambiguous: false,
      occurrences: 1,
      strategy: "eol",
      updatedContent: normalizeEol(updatedNorm, originalEol),
    };
  }
  if (eolCount > 1) {
    return { matched: false, ambiguous: true, occurrences: eolCount };
  }

  // 3. Trailing-whitespace-tolerant line block match
  const trimmedResult = tryTrimmedLineMatch(currentContent, oldString, newString, originalEol);
  if (trimmedResult) return trimmedResult;

  return { matched: false, ambiguous: false, occurrences: 0 };
}

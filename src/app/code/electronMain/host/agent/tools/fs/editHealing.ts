/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Deterministic edit-healing utilities inspired by VS Code Copilot Chat (`editFileHealing.tsx`):
 * handles Windows `\r\n` vs `\n` EOL mismatches, trailing line whitespace drift, and accidental
 * over-escaping without risking ambiguous multi-match corruptions.
 */

export type MatchStrategy = "exact" | "eol" | "trimmedLines" | "unescaped" | "indentAdjusted" | "lineAnchors";

export interface HealedReplacementResult {
  matched: boolean;
  ambiguous: boolean;
  occurrences: number;
  strategy?: MatchStrategy;
  updatedContent?: string;
}

/**
 * Unescapes over-escaped sequences emitted by some LLMs (adapted from Gemini CLI / Copilot Chat).
 */
export function unescapeOverEscapedString(input: string): string {
  return input.replace(/\\+(n|t|r|'|"|`|\\|\n)/g, (match, capturedChar: string) => {
    switch (capturedChar) {
      case "n": return "\n";
      case "t": return "\t";
      case "r": return "\r";
      case "'": return "'";
      case '"': return '"';
      case "`": return "`";
      case "\\": return "\\";
      case "\n": return "\n";
      default: return match;
    }
  });
}

function replaceAllExact(haystack: string, needle: string, replacement: string): string {
  return haystack.split(needle).join(replacement);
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

function leadingSpaces(line: string): string {
  const m = /^[ \t]*/.exec(line);
  return m ? m[0] : "";
}

function tryIndentAdjustedMatch(
  content: string,
  oldString: string,
  newString: string,
  eol: "\r\n" | "\n",
): HealedReplacementResult | null {
  const normContent = normalizeEol(content, "\n");
  const normOld = normalizeEol(oldString, "\n");
  const contentLines = normContent.split("\n");
  const oldLines = normOld.split("\n");
  if (oldLines.length < 2) return null;

  const trimmedOld = oldLines.map((l) => l.trim());
  const firstNonEmptyIdx = trimmedOld.findIndex((t) => t.length > 0);
  if (firstNonEmptyIdx === -1) return null;

  const oldBaseIndent = leadingSpaces(oldLines[firstNonEmptyIdx]!);
  const matchIndices: number[] = [];

  for (let i = 0; i <= contentLines.length - oldLines.length; i += 1) {
    let allMatch = true;
    for (let j = 0; j < oldLines.length; j += 1) {
      if (contentLines[i + j]!.trim() !== trimmedOld[j]) {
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
  const targetBaseIndent = leadingSpaces(contentLines[start + firstNonEmptyIdx]!);
  const normNewLines = normalizeEol(newString, "\n").split("\n");
  const reindentedNewLines = normNewLines.map((line) => {
    if (!line.trim()) return "";
    if (oldBaseIndent && line.startsWith(oldBaseIndent)) {
      return `${targetBaseIndent}${line.slice(oldBaseIndent.length)}`;
    }
    const lineIndent = leadingSpaces(line);
    if (!oldBaseIndent && targetBaseIndent) {
      return `${targetBaseIndent}${line}`;
    }
    return lineIndent.length >= oldBaseIndent.length
      ? `${targetBaseIndent}${line.slice(oldBaseIndent.length)}`
      : line;
  });

  const nextLines = [
    ...contentLines.slice(0, start),
    ...reindentedNewLines,
    ...contentLines.slice(start + oldLines.length),
  ];
  return {
    matched: true,
    ambiguous: false,
    occurrences: 1,
    strategy: "indentAdjusted",
    updatedContent: normalizeEol(nextLines.join("\n"), eol),
  };
}

/**
 * Strips sequential `N| ` / `L10| ` / `N: ` line prefixes copied from numbered read output
 * (such as `readBatch`) when every non-empty line carries a strictly sequential anchor.
 */
function stripSequentialLineAnchors(text: string): { text: string; stripped: boolean } {
  const lines = text.split(/\r?\n/);
  if (lines.length === 0) return { text, stripped: false };
  const anchorPrefix = /^\s*(?:L)?(\d+)(?:\||:)\s?(.*)$/;
  let previous: number | null = null;
  let anchored = 0;
  const strippedLines: string[] = [];
  for (const line of lines) {
    if (!line.trim()) {
      strippedLines.push("");
      continue;
    }
    const match = anchorPrefix.exec(line);
    if (!match) return { text, stripped: false };
    const lineNumber = Number(match[1]);
    if (previous !== null && lineNumber !== previous + 1) return { text, stripped: false };
    previous = lineNumber;
    anchored += 1;
    strippedLines.push(match[2] ?? "");
  }
  if (anchored === 0) return { text, stripped: false };
  return { text: strippedLines.join("\n"), stripped: true };
}

export function applyHealedReplace(
  currentContent: string,
  oldString: string,
  newString: string,
  expectedReplacements = 1,
): HealedReplacementResult {
  if (!oldString) {
    return { matched: false, ambiguous: false, occurrences: 0 };
  }
  const targetCount = Math.max(1, Math.floor(expectedReplacements || 1));
  const originalEol = detectLineEnding(currentContent);

  // 1. Exact verbatim match
  const exactCount = countOccurrences(currentContent, oldString);
  if (exactCount === targetCount) {
    return {
      matched: true,
      ambiguous: false,
      occurrences: exactCount,
      strategy: "exact",
      updatedContent: replaceAllExact(currentContent, oldString, normalizeEol(newString, originalEol)),
    };
  }
  if (exactCount > targetCount || (exactCount > 1 && targetCount === 1)) {
    return { matched: false, ambiguous: true, occurrences: exactCount };
  }

  // 2. Normalized EOL match (\r\n vs \n)
  const normContent = normalizeEol(currentContent, "\n");
  const normOld = normalizeEol(oldString, "\n");
  const eolCount = countOccurrences(normContent, normOld);
  if (eolCount === targetCount) {
    const updatedNorm = replaceAllExact(normContent, normOld, normalizeEol(newString, "\n"));
    return {
      matched: true,
      ambiguous: false,
      occurrences: eolCount,
      strategy: "eol",
      updatedContent: normalizeEol(updatedNorm, originalEol),
    };
  }
  if (eolCount > targetCount || (eolCount > 1 && targetCount === 1)) {
    return { matched: false, ambiguous: true, occurrences: eolCount };
  }

  // 3. Trailing-whitespace-tolerant line block match (single-occurrence safe)
  if (targetCount === 1) {
    const trimmedResult = tryTrimmedLineMatch(currentContent, oldString, newString, originalEol);
    if (trimmedResult) return trimmedResult;
  }

  // 4. Leading-indentation-shifted line block match (single-occurrence safe)
  if (targetCount === 1) {
    const indentResult = tryIndentAdjustedMatch(currentContent, oldString, newString, originalEol);
    if (indentResult) return indentResult;
  }

  // 5. LLM over-escape healing fallback (e.g., double-escaped newlines/quotes)
  const unescapedOld = unescapeOverEscapedString(oldString);
  if (unescapedOld !== oldString) {
    const normUnescapedOld = normalizeEol(unescapedOld, "\n");
    const unescapedCount = countOccurrences(normContent, normUnescapedOld);
    if (unescapedCount === targetCount) {
      const candidateNew = unescapeOverEscapedString(newString);
      const updatedNorm = replaceAllExact(normContent, normUnescapedOld, normalizeEol(candidateNew, "\n"));
      return {
        matched: true,
        ambiguous: false,
        occurrences: unescapedCount,
        strategy: "unescaped",
        updatedContent: normalizeEol(updatedNorm, originalEol),
      };
    }
    if (unescapedCount > targetCount) {
      return { matched: false, ambiguous: true, occurrences: unescapedCount };
    }
  }

  // 6. Numbered read output (`readBatch` `1| text` / `L10| text`) copied into oldText/newText
  const anchoredOld = stripSequentialLineAnchors(oldString);
  if (anchoredOld.stripped && anchoredOld.text.length < oldString.length) {
    const anchoredNew = stripSequentialLineAnchors(newString);
    const retried = applyHealedReplace(
      currentContent,
      anchoredOld.text,
      anchoredNew.stripped ? anchoredNew.text : newString,
      expectedReplacements,
    );
    if (retried.matched) {
      return { ...retried, strategy: "lineAnchors" };
    }
  }

  return { matched: false, ambiguous: false, occurrences: 0 };
}

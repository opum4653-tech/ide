/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { DiffContent } from "@app/sharedTypes";
import type { ChatMessage, ToolCallView } from "@app/state/sessionStore";
import {
  isFileChangePending,
  normalizeReviewPath,
  type PersistedFileDecision,
} from "@app/state/fileReviewStore";
import {
  computeUnifiedDiff,
  hunksToUnifiedLines,
  parsePatchToDiffLines,
  type DiffLine,
} from "@app/platform/files/unifiedDiff";

export interface PendingDiffLinesResult {
  addedLines: number[];
  deletedAfterLines: number[];
}

interface MatchedDiffPayload {
  toolCallId: string;
  oldText?: string;
  newText?: string;
  patch?: string;
  hunks?: DiffContent["diff"]["hunks"];
  isNew?: boolean;
}

const EMPTY_RESULT: PendingDiffLinesResult = {
  addedLines: [],
  deletedAfterLines: [],
};

function collectMatchingDiffs(
  filePath: string,
  cwd: string | undefined,
  messages: readonly ChatMessage[],
): MatchedDiffPayload[] {
  const targetKey = normalizeReviewPath(filePath, cwd);
  if (!targetKey) return [];

  const matched: MatchedDiffPayload[] = [];
  for (let mIdx = 0; mIdx < messages.length; mIdx++) {
    const parts = messages[mIdx]?.parts ?? [];
    for (let pIdx = 0; pIdx < parts.length; pIdx++) {
      const part = parts[pIdx];
      if (!part || part.kind !== "tool_call") continue;
      const tc: ToolCallView = part.toolCall;
      const content = tc.content ?? [];
      for (let cIdx = 0; cIdx < content.length; cIdx++) {
        const item = content[cIdx];
        if (!item || item.type !== "diff" || !item.diff?.path) continue;
        const candidateKey = normalizeReviewPath(item.diff.path, cwd);
        if (candidateKey !== targetKey) continue;
        matched.push({
          toolCallId: tc.toolCallId,
          oldText: item.diff.old,
          newText: item.diff.new,
          patch: item.diff.patch,
          hunks: item.diff.hunks,
          isNew: item.diff.isNew,
        });
      }
    }
  }
  return matched;
}

function extractLinesFromDiffLines(lines: readonly DiffLine[]): PendingDiffLinesResult {
  const addedSet = new Set<number>();
  const deletedSet = new Set<number>();
  let lastNewLine = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.kind === "add" && typeof line.newLine === "number" && line.newLine > 0) {
      addedSet.add(line.newLine);
      lastNewLine = line.newLine;
    } else if (line.kind === "context" && typeof line.newLine === "number" && line.newLine > 0) {
      lastNewLine = line.newLine;
    } else if (line.kind === "del") {
      let anchor = lastNewLine;
      if (anchor <= 0) {
        for (let k = i + 1; k < lines.length; k++) {
          const next = lines[k]!;
          if (next.kind === "hunk") break;
          if (typeof next.newLine === "number" && next.newLine > 0) {
            anchor = next.newLine;
            break;
          }
        }
      }
      deletedSet.add(Math.max(1, anchor));
    }
  }

  return {
    addedLines: [...addedSet].sort((a, b) => a - b),
    deletedAfterLines: [...deletedSet].sort((a, b) => a - b),
  };
}

/**
 * Derive pending AI-modified line highlights for a file opened in the workspace editor.
 * Returns empty arrays once the user accepts, rejects, or reverts the file changes.
 */
export function computePendingDiffLines(params: {
  filePath: string;
  currentContent: string;
  cwd?: string;
  messages: readonly ChatMessage[];
  sessionDecisions?: Readonly<Record<string, PersistedFileDecision>>;
}): PendingDiffLinesResult {
  const { filePath, currentContent, cwd, messages, sessionDecisions } = params;
  if (!filePath || !messages.length) return EMPTY_RESULT;

  const matched = collectMatchingDiffs(filePath, cwd, messages);
  if (matched.length === 0) return EMPTY_RESULT;

  const toolCallIds = matched.map((m) => m.toolCallId);
  if (!isFileChangePending(sessionDecisions, { path: filePath, toolCallIds }, cwd)) {
    return EMPTY_RESULT;
  }

  const first = matched[0]!;
  const latest = matched[matched.length - 1]!;

  if (typeof first.oldText === "string") {
    if (first.isNew || first.oldText === "") {
      if (!currentContent) return EMPTY_RESULT;
      const lineCount = currentContent.replace(/\r\n/g, "\n").split("\n").length;
      return {
        addedLines: Array.from({ length: lineCount }, (_, idx) => idx + 1),
        deletedAfterLines: [],
      };
    }
    const diffLines = computeUnifiedDiff(first.oldText, currentContent, 1);
    return extractLinesFromDiffLines(diffLines);
  }

  if (latest.patch && latest.patch.trim()) {
    return extractLinesFromDiffLines(parsePatchToDiffLines(latest.patch));
  }
  if (latest.hunks && latest.hunks.length > 0) {
    return extractLinesFromDiffLines(hunksToUnifiedLines([...latest.hunks]));
  }
  return EMPTY_RESULT;
}

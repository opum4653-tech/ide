/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const DEFAULT_HISTORY_MAX_MESSAGES = 50;

export function paginateHistoryEntries<T>(
  entries: readonly T[],
  beforeSeq?: number,
  maxMessages?: number,
): { entries: T[]; hasMore: boolean } {
  const effectiveLimit =
    Number.isSafeInteger(maxMessages) && (maxMessages as number) > 0
      ? (maxMessages as number)
      : DEFAULT_HISTORY_MAX_MESSAGES;
  const window =
    beforeSeq === undefined
      ? [...entries]
      : entries.filter((entry) => {
          const sequence =
            (entry as { seq?: unknown; sequence?: unknown }).seq ??
            (entry as { seq?: unknown; sequence?: unknown }).sequence;
          return (
            typeof sequence === "number" &&
            Number.isSafeInteger(sequence) &&
            sequence < beforeSeq
          );
        });
  if (window.length <= effectiveLimit) return { entries: window, hasMore: false };
  return { entries: window.slice(-effectiveLimit), hasMore: true };
}

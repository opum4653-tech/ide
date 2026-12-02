/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface InputHistory {
   
  items: string[];
   
  limit: number;
}

export function createInputHistory(limit = 50): InputHistory {
  return { items: [], limit: Math.max(1, limit) };
}

export function pushHistory(hist: InputHistory, text: string): InputHistory {
  const t = (text ?? "").trim();
  if (!t) return hist;
   
  if (hist.items.length > 0 && hist.items[hist.items.length - 1] === t) {
    return hist;
  }
   
  const filtered = hist.items.filter((x) => x !== t);
  filtered.push(t);
   
  const overflow = filtered.length - hist.limit;
  const items = overflow > 0 ? filtered.slice(overflow) : filtered;
  return { ...hist, items };
}

export function clearHistory(hist: InputHistory): InputHistory {
  return { ...hist, items: [] };
}

export interface NavigateResult {
   
  text: string;
   
  cursor: number;
}

/**
 * Navigate history from the current cursor (Up / Down).
 *  - cursor === items.length means "back in input box" (past the latest entry).
 *  - Up from items.length jumps to the newest item (items.length - 1).
 *  - Down to items.length returns draft (restoring the user's unsent input).
 *
 * @param hist History store
 * @param cursor Current cursor
 * @param direction "up" | "down"
 * @param draft Draft text restored when returning to input box (default empty)
 */
export function navigateHistory(
  hist: InputHistory,
  cursor: number,
  direction: "up" | "down",
  draft = "",
): NavigateResult {
  if (hist.items.length === 0) return { text: draft, cursor: hist.items.length };
  if (direction === "up") {
     
    const next = Math.max(0, cursor >= hist.items.length ? hist.items.length - 1 : cursor - 1);
    return { text: hist.items[next], cursor: next };
  }
   
  const next = Math.min(hist.items.length, cursor + 1);
  return { text: next >= hist.items.length ? draft : hist.items[next], cursor: next };
}

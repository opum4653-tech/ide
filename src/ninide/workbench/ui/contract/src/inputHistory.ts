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
 * 从当前游标导航(↑ 上翻 / ↓ 下翻)。
 *  - cursor === items.length 表示「回到输入框」(最新位置之外)。
 *  - ↑ 从 items.length 出发跳到最新一条(items.length-1)。
 *  - ↓ 到 items.length 时返回 draft(回到用户当前输入)。
 *
 * @param hist 历史
 * @param cursor 当前游标
 * @param direction "up" | "down"
 * @param draft 回到输入框时的回填文本(默认空串)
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

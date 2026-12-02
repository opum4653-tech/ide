/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Editor } from "@tiptap/core";

export interface EditorToolbarAction {
   
  id: string;
   
  label: string;
   
  icon?: string;
   
  shortcut?: string;
   
  order?: number;
   
  run: (editor: Editor) => void;
   
  isActive?: (editor: Editor) => boolean;
   
  isDisabled?: (editor: Editor) => boolean;
}

/**
 * 把插件贡献合并成可渲染的按钮列表。
 *
 * @param actions 槽位里的原始 payload(可能含 null / 缺字段的脏数据)
 * @param hidden  宿主显式隐藏的 id;插件无法绕过宿主的隐藏名单
 */
export function mergeToolbarActions(
  actions: readonly (EditorToolbarAction | undefined | null)[] | undefined,
  hidden: readonly string[] = [],
): EditorToolbarAction[] {
  if (!actions || actions.length === 0) return [];
  const hiddenSet = new Set(hidden);
  const seen = new Set<string>();
  const merged: EditorToolbarAction[] = [];
  for (const action of actions) {
    if (!action || typeof action !== "object") continue;
    const { id, label, run } = action;
    if (typeof id !== "string" || id.length === 0) continue;
    if (typeof label !== "string" || label.length === 0) continue;
    if (typeof run !== "function") continue;
    if (hiddenSet.has(id) || seen.has(id)) continue;
    seen.add(id);
    merged.push(action);
  }
  return merged
    .map((action, index) => ({ action, index }))
    .sort((a, b) => (a.action.order ?? 0) - (b.action.order ?? 0) || a.index - b.index)
    .map(({ action }) => action);
}

export function runToolbarAction(action: EditorToolbarAction, editor: Editor): boolean {
  try {
    action.run(editor);
    return true;
  } catch {
    return false;
  }
}

export function toolbarActionActive(action: EditorToolbarAction, editor: Editor): boolean {
  if (typeof action.isActive !== "function") return false;
  try {
    return action.isActive(editor) === true;
  } catch {
    return false;
  }
}

export function toolbarActionDisabled(action: EditorToolbarAction, editor: Editor): boolean {
  if (typeof action.isDisabled !== "function") return false;
  try {
    return action.isDisabled(editor) === true;
  } catch {
    return false;
  }
}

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
 * Merge plugin-contributed toolbar actions into a renderable list.
 *
 * @param actions Raw slot payloads (may contain null or incomplete fields)
 * @param hidden  IDs explicitly hidden by the host; plugins cannot bypass this allow/denylist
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

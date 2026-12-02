/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const TOPBAR_ACTION_SHORTCUTS = {
   
  exportMarkdown: "mod+shift+e",
   
  togglePin: "mod+shift+p",
   
  archive: "mod+shift+a",

  shortcutsHelp: "?",

  draft: "mod+shift+d",
} as const;

export type TopbarActionShortcut = keyof typeof TOPBAR_ACTION_SHORTCUTS;

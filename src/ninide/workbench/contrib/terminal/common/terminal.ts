/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/workbench/contrib/terminal/common/terminal.ts at
 *  3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/ninide/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

export const TERMINAL_VIEW_ID = "terminal";

export interface ITerminalFont {
  fontFamily: string;
  fontSize: number;
  letterSpacing: number;
  lineHeight: number;
  charWidth?: number;
  charHeight?: number;
}

export const enum TerminalCommandId {
  Toggle = "workbench.action.terminal.toggleTerminal",
  Kill = "workbench.action.terminal.kill",
  QuickKill = "workbench.action.terminal.killInstance",
  Rename = "workbench.action.terminal.rename",
  RenameWithArgs = "workbench.action.terminal.renameWithArg",
  Split = "workbench.action.terminal.split",
  SplitInstance = "workbench.action.terminal.splitInstance",
  New = "workbench.action.terminal.new",
  NewWithProfile = "workbench.action.terminal.newWithProfile",
  Clear = "workbench.action.terminal.clear",
  FindShow = "workbench.action.terminal.focusFind",
  FindHide = "workbench.action.terminal.hideFind",
  FindNext = "workbench.action.terminal.findNext",
  FindPrevious = "workbench.action.terminal.findPrevious",
  Focus = "workbench.action.terminal.focus",
  FocusNext = "workbench.action.terminal.focusNext",
  FocusPrevious = "workbench.action.terminal.focusPrevious",
  ToggleSizeToContentWidth = "workbench.action.terminal.sizeToContentWidth",
}

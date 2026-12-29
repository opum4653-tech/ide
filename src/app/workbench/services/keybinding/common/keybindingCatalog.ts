/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Registers built-in workbench commands and default keybindings via Monaco's official KeybindingsRegistry.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KeyChord } from "monaco-editor/esm/vs/base/common/keyCodes";
import { KeyCode } from "monaco-editor/esm/vs/editor/common/standalone/standaloneEnums";
import { KeybindingsRegistry } from "monaco-editor/esm/vs/platform/keybinding/common/keybindingsRegistry";

const CTRL_CMD = 2048;
const SHIFT = 1024;
const ALT = 512;

export type KeybindingCategory =
  | "File"
  | "Edit"
  | "Window"
  | "Help"
  | "Editor"
  | "Chat"
  | "Model"
  | "View";

export const MODEL_COMMAND_PREFIX = "workbench.action.chat.model:";

export function getModelCommandId(modelId: string): string {
  return `${MODEL_COMMAND_PREFIX}${modelId}`;
}

export function parseModelCommandId(commandId: string): string | null {
  return commandId.startsWith(MODEL_COMMAND_PREFIX)
    ? commandId.slice(MODEL_COMMAND_PREFIX.length)
    : null;
}

export function describeDynamicModelCommand(
  modelId: string,
  label?: string,
  providerId?: string,
): KeybindingCommandDescriptor {
  const display = label?.trim() || modelId;
  return {
    id: getModelCommandId(modelId),
    title: `Select Model: ${display}`,
    category: "Model",
    description: `Switch the active model to ${display}`,
    keywords: `model switch ${display} ${modelId} ${providerId ?? ""}`.trim(),
    editable: true,
  };
}

export interface KeybindingCommandDescriptor {
  readonly id: string;
  readonly title: string;
  readonly category: KeybindingCategory;
  readonly description: string;
  readonly keywords: string;
  readonly editable: boolean;
  readonly informationalLabel?: string;
}

export const WORKBENCH_COMMAND_CATALOG: readonly KeybindingCommandDescriptor[] = [
  // File Menu
  {
    id: "workbench.action.newChat",
    title: "New Chat",
    category: "File",
    description: "Start a new conversation or task",
    keywords: "new chat task conversation file",
    editable: true,
  },
  {
    id: "workbench.action.files.openFile",
    title: "Open File...",
    category: "File",
    description: "Choose a file to open in the workspace editor",
    keywords: "open file picker",
    editable: true,
  },
  {
    id: "workbench.action.files.openFolder",
    title: "Open Folder...",
    category: "File",
    description: "Open a project directory as active workspace",
    keywords: "open folder workspace project",
    editable: true,
  },
  {
    id: "workbench.action.addRootFolder",
    title: "Add Folder to Workspace...",
    category: "File",
    description: "Register another project folder in the sidebar",
    keywords: "add folder workspace repository",
    editable: true,
  },
  {
    id: "workbench.action.closeFolder",
    title: "Close Folder",
    category: "File",
    description: "Close the currently active workspace folder",
    keywords: "close folder workspace",
    editable: true,
  },
  {
    id: "workbench.action.openSettings",
    title: "Settings",
    category: "File",
    description: "Open application preferences and configuration",
    keywords: "settings preferences options config",
    editable: true,
  },
  {
    id: "workbench.action.closeWindow",
    title: "Close Window",
    category: "File",
    description: "Close the current application window",
    keywords: "close window file",
    editable: true,
  },
  {
    id: "workbench.action.quit",
    title: "Exit",
    category: "File",
    description: "Quit the application",
    keywords: "exit quit application",
    editable: true,
  },

  // Edit Menu & Context Menu
  {
    id: "undo",
    title: "Undo",
    category: "Edit",
    description: "Undo the previous text edit",
    keywords: "undo edit history",
    editable: true,
  },
  {
    id: "redo",
    title: "Redo",
    category: "Edit",
    description: "Redo the previously undone edit",
    keywords: "redo edit history",
    editable: true,
  },
  {
    id: "editor.action.clipboardCutAction",
    title: "Cut",
    category: "Edit",
    description: "Cut selected text to the clipboard",
    keywords: "cut clipboard edit",
    editable: true,
  },
  {
    id: "editor.action.clipboardCopyAction",
    title: "Copy",
    category: "Edit",
    description: "Copy selected content to the clipboard",
    keywords: "copy clipboard edit",
    editable: true,
  },
  {
    id: "editor.action.clipboardPasteAction",
    title: "Paste",
    category: "Edit",
    description: "Paste clipboard contents at the active cursor",
    keywords: "paste clipboard edit",
    editable: true,
  },
  {
    id: "actions.find",
    title: "Find",
    category: "Edit",
    description: "Find inside the active conversation, settings, or search",
    keywords: "find search filter",
    editable: true,
  },
  {
    id: "editor.action.selectAll",
    title: "Select All",
    category: "Edit",
    description: "Select all text in the active focus area",
    keywords: "select all edit",
    editable: true,
  },

  // Window Menu
  {
    id: "workbench.action.minimizeWindow",
    title: "Minimize",
    category: "Window",
    description: "Minimize the active window",
    keywords: "minimize window",
    editable: true,
  },
  {
    id: "workbench.action.toggleMaximizeWindow",
    title: "Maximize",
    category: "Window",
    description: "Toggle window maximize state",
    keywords: "maximize restore window",
    editable: true,
  },
  {
    id: "workbench.action.windowClose",
    title: "Close",
    category: "Window",
    description: "Close this workbench window",
    keywords: "close window",
    editable: true,
  },

  // Help Menu
  {
    id: "workbench.action.toggleDevTools",
    title: "Toggle Developer Tools",
    category: "Help",
    description: "Open or close Electron Developer Tools",
    keywords: "devtools inspect debug console help",
    editable: true,
  },

  // Editor Group Menu
  {
    id: "workbench.action.showAllEditors",
    title: "Show Opened Editors",
    category: "Editor",
    description: "List and filter currently opened editor tabs",
    keywords: "opened editors tabs list",
    editable: true,
  },
  {
    id: "workbench.action.closeAllEditors",
    title: "Close All",
    category: "Editor",
    description: "Close every open tab in the workspace editor",
    keywords: "close all editors tabs",
    editable: true,
  },
  {
    id: "workbench.action.closeUnmodifiedEditors",
    title: "Close Saved",
    category: "Editor",
    description: "Close clean saved editor tabs while keeping dirty edits",
    keywords: "close saved clean editors",
    editable: true,
  },
  {
    id: "workbench.action.togglePreviewEditors",
    title: "Enable Preview Editors",
    category: "Editor",
    description: "Toggle single-tab preview reuse when browsing files",
    keywords: "preview editors tabs",
    editable: true,
  },
  {
    id: "workbench.action.lockEditorGroup",
    title: "Lock Group",
    category: "Editor",
    description: "Lock or unlock the current workspace editor group",
    keywords: "lock editor group",
    editable: true,
  },
  {
    id: "workbench.action.configureEditors",
    title: "Configure Editors",
    category: "Editor",
    description: "Open Code Intelligence and Editor settings",
    keywords: "configure editors settings code",
    editable: true,
  },
  {
    id: "editor.action.toggleSvgViewMode",
    title: "Toggle SVG Preview / Source",
    category: "Editor",
    description: "Switch active SVG tab between rendered preview and XML source",
    keywords: "svg preview source xml editor",
    editable: true,
  },
  {
    id: "editor.action.copyMessage",
    title: "Copy Message",
    category: "Chat",
    description: "Copy the targeted conversation message to the clipboard",
    keywords: "copy message clipboard chat",
    editable: true,
  },

  // Chat Header & Actions
  {
    id: "workbench.action.chat.newDraft",
    title: "New draft",
    category: "Chat",
    description: "Open or toggle the Markdown draft pad",
    keywords: "new draft markdown scratchpad",
    editable: true,
  },
  {
    id: "workbench.action.chat.exportMarkdown",
    title: "Export as Markdown",
    category: "Chat",
    description: "Save the active conversation as a Markdown file",
    keywords: "export markdown conversation save",
    editable: true,
  },
  {
    id: "workbench.action.chat.togglePin",
    title: "Pin session",
    category: "Chat",
    description: "Pin or unpin the active conversation",
    keywords: "pin unpin session chat",
    editable: true,
  },
  {
    id: "workbench.action.chat.archiveSession",
    title: "Archive session",
    category: "Chat",
    description: "Move the active session to the archive",
    keywords: "archive session chat",
    editable: true,
  },
  {
    id: "workbench.action.chat.retryLast",
    title: "Retry Last Message",
    category: "Chat",
    description: "Re-send the previous user message in the active chat",
    keywords: "retry resend last prompt chat",
    editable: true,
  },
  {
    id: "workbench.action.chat.prefillLast",
    title: "Edit Last Message in Composer",
    category: "Chat",
    description: "Populate the composer with your previous prompt",
    keywords: "prefill edit last prompt chat",
    editable: true,
  },
  {
    id: "workbench.action.chat.pauseGeneration",
    title: "Pause Generation",
    category: "Chat",
    description: "Stop active streaming or tool execution",
    keywords: "pause stop cancel stream chat",
    editable: true,
  },
  {
    id: "workbench.action.chat.clearComposer",
    title: "Clear Composer",
    category: "Chat",
    description: "Clear text currently typed in the chat composer",
    keywords: "clear composer reset chat",
    editable: true,
  },
  {
    id: "workbench.action.chat.toggleCanvas",
    title: "Toggle Canvas",
    category: "Chat",
    description: "Show or hide the interactive artifact canvas",
    keywords: "canvas toggle preview chat",
    editable: true,
  },
  {
    id: "workbench.action.chat.toggleToolPanel",
    title: "Toggle Tool Panel",
    category: "Chat",
    description: "Show or hide the side tool inspector panel",
    keywords: "tool panel toggle chat",
    editable: true,
  },

  // Composer Modes
  {
    id: "workbench.action.chat.mode.agent",
    title: "Mode: Agent",
    category: "Chat",
    description: "Switch chat composer to Agent mode",
    keywords: "mode agent autonomous chat",
    editable: true,
  },
  {
    id: "workbench.action.chat.mode.plan",
    title: "Mode: Plan",
    category: "Chat",
    description: "Switch chat composer to Plan mode",
    keywords: "mode plan planning readonly chat",
    editable: true,
  },
  {
    id: "workbench.action.chat.mode.debug",
    title: "Mode: Debug",
    category: "Chat",
    description: "Switch chat composer to Debug mode",
    keywords: "mode debug diagnostics chat",
    editable: true,
  },
  {
    id: "workbench.action.chat.mode.ask",
    title: "Mode: Ask",
    category: "Chat",
    description: "Switch chat composer to Ask mode",
    keywords: "mode ask question chat",
    editable: true,
  },

  // Reasoning Effort Levels
  {
    id: "workbench.action.chat.thinking.off",
    title: "Effort: Off",
    category: "Model",
    description: "Set model reasoning effort to Off",
    keywords: "effort thinking off reasoning model",
    editable: true,
  },
  {
    id: "workbench.action.chat.thinking.minimal",
    title: "Effort: Minimal",
    category: "Model",
    description: "Set model reasoning effort to Minimal",
    keywords: "effort thinking minimal reasoning model",
    editable: true,
  },
  {
    id: "workbench.action.chat.thinking.low",
    title: "Effort: Low",
    category: "Model",
    description: "Set model reasoning effort to Low",
    keywords: "effort thinking low reasoning model",
    editable: true,
  },
  {
    id: "workbench.action.chat.thinking.medium",
    title: "Effort: Medium",
    category: "Model",
    description: "Set model reasoning effort to Medium",
    keywords: "effort thinking medium reasoning model",
    editable: true,
  },
  {
    id: "workbench.action.chat.thinking.high",
    title: "Effort: High",
    category: "Model",
    description: "Set model reasoning effort to High",
    keywords: "effort thinking high reasoning model",
    editable: true,
  },
  {
    id: "workbench.action.chat.thinking.xhigh",
    title: "Effort: XHigh",
    category: "Model",
    description: "Set model reasoning effort to XHigh",
    keywords: "effort thinking xhigh max reasoning model",
    editable: true,
  },

  // View & Navigation
  {
    id: "workbench.action.quickOpen",
    title: "Search Sessions",
    category: "View",
    description: "Open quick search across sessions and knowledge",
    keywords: "search sessions quick open command",
    editable: true,
  },
  {
    id: "workbench.action.toggleSidebarVisibility",
    title: "Toggle Sidebar",
    category: "View",
    description: "Expand or collapse the left navigation sidebar",
    keywords: "toggle sidebar collapse layout view",
    editable: true,
  },
  {
    id: "workbench.action.terminal.toggleTerminal",
    title: "Toggle Terminal",
    category: "View",
    description: "Show or hide the integrated terminal panel",
    keywords: "terminal toggle console shell view",
    editable: true,
  },

  // Built-in Composer Triggers (displayed in Keyboard Shortcuts reference)
  {
    id: "workbench.action.chat.send",
    title: "Send Message",
    category: "Chat",
    description: "Submit the message in the active chat composer",
    keywords: "send submit message enter",
    editable: false,
    informationalLabel: "Ctrl/Cmd+Enter",
  },
  {
    id: "workbench.action.chat.newline",
    title: "New Line",
    category: "Chat",
    description: "Insert a line break inside the composer",
    keywords: "newline shift enter",
    editable: false,
    informationalLabel: "Shift+Enter",
  },
  {
    id: "workbench.action.chat.slashCommands",
    title: "Trigger Skill / Command Completion",
    category: "Chat",
    description: "Open the slash command and skill picker",
    keywords: "slash commands skills trigger",
    editable: false,
    informationalLabel: "/",
  },
  {
    id: "workbench.action.chat.contextMention",
    title: "Reference File in Context",
    category: "Chat",
    description: "Attach files or symbols to the prompt using @",
    keywords: "mention context files attach",
    editable: false,
    informationalLabel: "@",
  },
];

let defaultsRegistered = false;

export function ensureDefaultKeybindingsRegistered(): void {
  if (defaultsRegistered) return;
  defaultsRegistered = true;

  const weight = 200;
  const rules: Array<{
    id: string;
    weight?: number;
    primary?: number;
    secondary?: number[];
    mac?: { primary?: number; secondary?: number[] };
  }> = [
    { id: "workbench.action.newChat", primary: CTRL_CMD | KeyCode.KeyN },
    { id: "workbench.action.files.openFile", primary: CTRL_CMD | KeyCode.KeyO },
    {
      id: "workbench.action.files.openFolder",
      primary: KeyChord(CTRL_CMD | KeyCode.KeyK, CTRL_CMD | KeyCode.KeyO),
    },
    {
      id: "workbench.action.closeFolder",
      primary: KeyChord(CTRL_CMD | KeyCode.KeyK, KeyCode.KeyF),
    },
    { id: "workbench.action.openSettings", primary: CTRL_CMD | KeyCode.Comma },
    {
      id: "workbench.action.closeWindow",
      primary: ALT | KeyCode.F4,
      mac: { primary: CTRL_CMD | KeyCode.KeyW },
    },
    { id: "undo", primary: CTRL_CMD | KeyCode.KeyZ },
    {
      id: "redo",
      primary: CTRL_CMD | KeyCode.KeyY,
      mac: { primary: CTRL_CMD | SHIFT | KeyCode.KeyZ },
    },
    { id: "editor.action.clipboardCutAction", primary: CTRL_CMD | KeyCode.KeyX },
    { id: "editor.action.clipboardCopyAction", primary: CTRL_CMD | KeyCode.KeyC },
    { id: "editor.action.clipboardPasteAction", primary: CTRL_CMD | KeyCode.KeyV },
    { id: "actions.find", primary: CTRL_CMD | KeyCode.KeyF },
    { id: "editor.action.selectAll", primary: CTRL_CMD | KeyCode.KeyA },
    {
      id: "workbench.action.toggleDevTools",
      primary: CTRL_CMD | SHIFT | KeyCode.KeyI,
      secondary: [KeyCode.F12],
      mac: { primary: CTRL_CMD | ALT | KeyCode.KeyI, secondary: [KeyCode.F12] },
    },
    {
      id: "workbench.action.closeAllEditors",
      primary: KeyChord(CTRL_CMD | KeyCode.KeyK, KeyCode.KeyW),
    },
    {
      id: "workbench.action.closeUnmodifiedEditors",
      primary: KeyChord(CTRL_CMD | KeyCode.KeyK, KeyCode.KeyU),
    },
    { id: "workbench.action.chat.newDraft", primary: CTRL_CMD | SHIFT | KeyCode.KeyD },
    { id: "workbench.action.chat.exportMarkdown", primary: CTRL_CMD | SHIFT | KeyCode.KeyE },
    { id: "workbench.action.chat.togglePin", primary: CTRL_CMD | SHIFT | KeyCode.KeyP },
    { id: "workbench.action.chat.archiveSession", primary: CTRL_CMD | SHIFT | KeyCode.KeyA },
    { id: "workbench.action.chat.retryLast", primary: CTRL_CMD | KeyCode.KeyR },
    { id: "workbench.action.chat.prefillLast", primary: CTRL_CMD | KeyCode.KeyE },
    { id: "workbench.action.chat.pauseGeneration", primary: CTRL_CMD | KeyCode.KeyP },
    { id: "workbench.action.chat.clearComposer", primary: CTRL_CMD | KeyCode.KeyL },
    { id: "workbench.action.chat.toggleCanvas", primary: CTRL_CMD | SHIFT | KeyCode.KeyC },
    { id: "workbench.action.chat.toggleToolPanel", primary: CTRL_CMD | SHIFT | KeyCode.KeyT },
    { id: "workbench.action.quickOpen", primary: CTRL_CMD | KeyCode.KeyK, weight: 100 },
    {
      id: "workbench.action.toggleSidebarVisibility",
      primary: CTRL_CMD | KeyCode.KeyB,
      secondary: [CTRL_CMD | KeyCode.Backslash],
    },
    { id: "workbench.action.terminal.toggleTerminal", primary: CTRL_CMD | KeyCode.Backquote },
  ];

  for (const rule of rules) {
    KeybindingsRegistry.registerKeybindingRule({ weight, ...rule });
  }
}

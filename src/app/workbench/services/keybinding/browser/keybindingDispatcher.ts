/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Global keyboard dispatcher mirroring VS Code's AbstractKeybindingService chord state machine.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root for license information.
 *--------------------------------------------------------------------------------------------*/

import { workbenchKeybindingService } from "../common/keybindingStore";

const NATIVE_EDIT_COMMAND_IDS = new Set([
  "undo",
  "redo",
  "editor.action.clipboardCutAction",
  "editor.action.clipboardCopyAction",
  "editor.action.clipboardPasteAction",
  "editor.action.selectAll",
]);

const ALLOW_IN_TEXT_INPUT = new Set([
  "workbench.action.openSettings",
  "workbench.action.toggleSidebarVisibility",
  "workbench.action.terminal.toggleTerminal",
  "workbench.action.newChat",
  "actions.find",
  "workbench.action.quickOpen",
  "workbench.action.chat.pauseGeneration",
  "workbench.action.chat.clearComposer",
  "workbench.action.chat.retryLast",
  "workbench.action.chat.prefillLast",
  "workbench.action.chat.toggleCanvas",
  "workbench.action.chat.toggleToolPanel",
  "workbench.action.chat.newDraft",
  "workbench.action.chat.exportMarkdown",
  "workbench.action.chat.togglePin",
  "workbench.action.chat.archiveSession",
]);

function isAllowedInTextInput(commandId: string): boolean {
  return (
    ALLOW_IN_TEXT_INPUT.has(commandId) ||
    commandId.startsWith("workbench.action.chat.mode.") ||
    commandId.startsWith("workbench.action.chat.thinking.") ||
    commandId.startsWith("workbench.action.chat.model:")
  );
}
function isEditableOrMonacoTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(
    target.closest("input, textarea, select, [contenteditable='true'], [contenteditable=''], [contenteditable='plaintext-only'], .monaco-editor"),
  );
}

class KeybindingDispatcherImpl {
  private refCount = 0;
  private activeChords: string[] = [];
  private chordResetTimer: number | null = null;
  private prefixFallbackTimer: number | null = null;

  private clearTimers(): void {
    if (this.chordResetTimer !== null) {
      window.clearTimeout(this.chordResetTimer);
      this.chordResetTimer = null;
    }
    if (this.prefixFallbackTimer !== null) {
      window.clearTimeout(this.prefixFallbackTimer);
      this.prefixFallbackTimer = null;
    }
  }

  private leaveChordMode(): void {
    this.clearTimers();
    this.activeChords = [];
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented) return;
    if (workbenchKeybindingService.isRecording()) return;

    const extracted = workbenchKeybindingService.eventToDispatchChord(event);
    if (!extracted) return;

    const { dispatchChord } = extracted;
    const inEditable = isEditableOrMonacoTarget(event.target);

    if (this.activeChords.length === 0) {
      const result = workbenchKeybindingService.resolve([], dispatchChord);
      if (result.kind === 1) {
        if (inEditable && dispatchChord === "ctrl+K" && isInsideMonacoEditor(event.target)) {
          return;
        }
        event.preventDefault();
        this.activeChords = [dispatchChord];
        const fallbackCmd = workbenchKeybindingService.findSingleChordCommand(dispatchChord);
        this.clearTimers();
        this.chordResetTimer = window.setTimeout(() => {
          this.leaveChordMode();
        }, 1500);
        if (fallbackCmd) {
          this.prefixFallbackTimer = window.setTimeout(() => {
            this.leaveChordMode();
            workbenchKeybindingService.executeCommand(fallbackCmd);
          }, 420);
        }
        return;
      }

      if (result.kind === 2 && result.commandId) {
        const commandId = result.commandId;
        if (
          NATIVE_EDIT_COMMAND_IDS.has(commandId) &&
          !workbenchKeybindingService.isCommandUsingCustomKey(commandId)
        ) {
          return;
        }
        if (inEditable && !isAllowedInTextInput(commandId) && !workbenchKeybindingService.isCommandUsingCustomKey(commandId)) {
          return;
        }
        if (commandId === "workbench.action.toggleSidebarVisibility" && dispatchChord.endsWith("+B")) {
          const el = event.target as HTMLElement | null;
          if (el?.isContentEditable) return;
        }
        if (workbenchKeybindingService.executeCommand(commandId)) {
          event.preventDefault();
        }
      }
      return;
    }

    const prefix = [...this.activeChords];
    this.leaveChordMode();

    const chordResult = workbenchKeybindingService.resolve(prefix, dispatchChord);
    if (chordResult.kind === 2 && chordResult.commandId) {
      if (workbenchKeybindingService.executeCommand(chordResult.commandId)) {
        event.preventDefault();
      }
      return;
    }

    if (prefix.length === 1 && prefix[0] === dispatchChord) {
      const immediate = workbenchKeybindingService.findSingleChordCommand(dispatchChord);
      if (immediate && workbenchKeybindingService.executeCommand(immediate)) {
        event.preventDefault();
      }
    }
  };

  acquire(): () => void {
    if (typeof window === "undefined") return () => undefined;
    if (this.refCount === 0) {
      window.addEventListener("keydown", this.onKeyDown);
    }
    this.refCount++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.refCount = Math.max(0, this.refCount - 1);
      if (this.refCount === 0) {
        this.leaveChordMode();
        window.removeEventListener("keydown", this.onKeyDown);
      }
    };
  }
}

function isInsideMonacoEditor(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && Boolean(target.closest(".monaco-editor"));
}

export const globalKeybindingDispatcher = new KeybindingDispatcherImpl();

// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KeyCode } from "monaco-editor/esm/vs/editor/common/standalone/standaloneEnums";
import { KeyCodeChord } from "monaco-editor/esm/vs/base/common/keybindings";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  formatChordsUiLabel,
  installGlobalKeybindingDispatcher,
  matchesShortcutQuery,
  parseUserKeybinding,
  workbenchKeybindingService,
} from "../browser/index";

describe("@app/keybinding VS Code resolver, search filter, and dispatcher", () => {
  beforeEach(() => {
    window.localStorage.clear();
    workbenchKeybindingService.resetAllKeybindings();
    workbenchKeybindingService.endRecording();
    vi.useRealTimers();
  });

  afterEach(() => {
    workbenchKeybindingService.resetAllKeybindings();
    workbenchKeybindingService.endRecording();
    vi.useRealTimers();
  });

  it("parses single-chord and multi-chord specs using Monaco KeyCodeUtils", () => {
    const single = parseUserKeybinding("ctrl+shift+p", 1);
    expect(single?.chords).toHaveLength(1);
    expect(single?.chords[0]?.ctrlKey).toBe(true);
    expect(single?.chords[0]?.shiftKey).toBe(true);
    expect(single?.chords[0]?.keyCode).toBe(KeyCode.KeyP);

    const multi = parseUserKeybinding("ctrl+k ctrl+o", 1);
    expect(multi?.chords).toHaveLength(2);
    expect(formatChordsUiLabel(multi!.chords, 1)).toBe("Ctrl+K Ctrl+O");
  });

  it("supports override, unbind, conflict detection, and reset on VS Code KeybindingResolver", () => {
    expect(workbenchKeybindingService.lookupShortcutLabel("workbench.action.newChat")).toBe("Ctrl+N");

    const altChord = [new KeyCodeChord(true, true, false, false, KeyCode.KeyM)];
    workbenchKeybindingService.setUserKeybinding("workbench.action.newChat", altChord);
    expect(workbenchKeybindingService.lookupShortcutLabel("workbench.action.newChat")).toBe(
      "Ctrl+Shift+M",
    );

    const conflicts = workbenchKeybindingService.findConflicts(
      altChord,
      "workbench.action.openSettings",
    );
    expect(conflicts.some((c) => c.commandId === "workbench.action.newChat")).toBe(true);

    workbenchKeybindingService.removeKeybinding("workbench.action.newChat");
    expect(workbenchKeybindingService.lookupShortcutLabel("workbench.action.newChat")).toBeUndefined();

    const unboundEntry = workbenchKeybindingService
      .getEntries()
      .find((entry) => entry.commandId === "workbench.action.newChat");
    expect(unboundEntry?.source).toBe("unbound");

    workbenchKeybindingService.resetCommandKeybinding("workbench.action.newChat");
    expect(workbenchKeybindingService.lookupShortcutLabel("workbench.action.newChat")).toBe("Ctrl+N");
  });

  it("filters shortcuts with VS Code filters.js word/substring matching and @source/@unbound tokens", () => {
    workbenchKeybindingService.setUserKeybinding("workbench.action.newChat", "ctrl+alt+n");
    workbenchKeybindingService.removeKeybinding("workbench.action.openSettings");

    const entries = workbenchKeybindingService.getEntries();
    const userOnly = entries.filter((entry) => matchesShortcutQuery("@source:user", entry));
    expect(userOnly.map((e) => e.commandId)).toContain("workbench.action.newChat");
    expect(userOnly.map((e) => e.commandId)).not.toContain("workbench.action.quickOpen");

    const unboundOnly = entries.filter((entry) => matchesShortcutQuery("@unbound", entry));
    expect(unboundOnly.map((e) => e.commandId)).toContain("workbench.action.openSettings");

    const byTitle = entries.filter((entry) => matchesShortcutQuery("New Chat", entry));
    expect(byTitle.map((e) => e.commandId)).toContain("workbench.action.newChat");
  });

  it("dispatches single-chord and 2-chord shortcuts globally and pauses during recording", () => {
    vi.useFakeTimers();
    const disposeDispatcher = installGlobalKeybindingDispatcher();
    const newChatSpy = vi.fn();
    const openFolderSpy = vi.fn();
    const quickOpenSpy = vi.fn();
    const u1 = workbenchKeybindingService.registerHandler("workbench.action.newChat", newChatSpy);
    const u2 = workbenchKeybindingService.registerHandler(
      "workbench.action.files.openFolder",
      openFolderSpy,
    );
    const u3 = workbenchKeybindingService.registerHandler(
      "workbench.action.quickOpen",
      quickOpenSpy,
    );

    try {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "n", ctrlKey: true, bubbles: true, cancelable: true }),
      );
      expect(newChatSpy).toHaveBeenCalledTimes(1);

      // Pause dispatch while recording a shortcut
      workbenchKeybindingService.beginRecording("workbench.action.newChat");
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "n", ctrlKey: true, bubbles: true, cancelable: true }),
      );
      expect(newChatSpy).toHaveBeenCalledTimes(1);
      workbenchKeybindingService.endRecording("workbench.action.newChat");

      // Two-chord sequence Ctrl+K Ctrl+O triggers openFolder without firing quickOpen fallback
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true, cancelable: true }),
      );
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "o", ctrlKey: true, bubbles: true, cancelable: true }),
      );
      vi.advanceTimersByTime(500);
      expect(openFolderSpy).toHaveBeenCalledTimes(1);
      expect(quickOpenSpy).toHaveBeenCalledTimes(0);

      // Single Ctrl+K waits for chord timeout fallback and runs quickOpen
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true, cancelable: true }),
      );
      vi.advanceTimersByTime(450);
      expect(quickOpenSpy).toHaveBeenCalledTimes(1);
    } finally {
      u1();
      u2();
      u3();
      disposeDispatcher();
    }
  });
});

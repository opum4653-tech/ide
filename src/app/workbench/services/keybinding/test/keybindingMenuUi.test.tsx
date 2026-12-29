// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TitleBar } from "@app/shell";
import { ShortcutsSettingsPage } from "../../../contrib/settings/src/components/ShortcutsSettingsPage";
import { PermissionPicker } from "../../../contrib/workbench/src/components/pickers/PermissionPicker";
import { ModelSelector } from "../../../contrib/workbench/src/components/pickers/ModelSelector";
import {
  installGlobalKeybindingDispatcher,
  workbenchKeybindingService,
} from "../browser/index";

const { permissionModeSetMock } = vi.hoisted(() => ({
  permissionModeSetMock: vi.fn(async () => undefined),
}));

vi.mock("@app/platform/electronApi", () => ({
  getCurrentWindow: () => ({
    minimize: vi.fn(),
    toggleMaximize: vi.fn(),
    close: vi.fn(),
  }),
  invoke: vi.fn(async () => undefined),
  openOne: vi.fn(async () => null),
  listen: vi.fn(async () => () => {}),
  listenSafe: vi.fn(async () => () => {}),
}));

vi.mock("@app/contract/ninsorAgentClient", () => ({
  ninsorAgentCreateWorkspace: vi.fn(async () => null),
  ninsorAgentListWorkspaces: vi.fn(async () => []),
  permissionModeGet: vi.fn(async () => "agent"),
  permissionModeSet: permissionModeSetMock,
  providersList: vi.fn(async () => ({ providers: [], models: [] })),
  flattenModels: () => [],
  internalReload: vi.fn(async () => undefined),
}));

vi.mock("@/lib/platform/localization", () => ({
  useT: (key: string) => {
    const map: Record<string, string> = {
      "permission.modes.agent": "Agent",
      "permission.modes.plan": "Plan",
      "permission.modes.debug": "Debug",
      "permission.modes.ask": "Ask",
      "permission.mode_change_failed": "Failed to switch mode",
    };
    return map[key] ?? key;
  },
}));

vi.mock("@/stores/sessionsStore", () => ({
  useSessionsStore: {
    getState: () => ({
      setWorkspaces: vi.fn(),
      setExpanded: vi.fn(),
    }),
  },
}));

describe("TitleBar, Mode, and Model menu hover Pencil recorder and Settings sync", () => {
  beforeEach(() => {
    permissionModeSetMock.mockClear();
    window.localStorage.clear();
    workbenchKeybindingService.resetAllKeybindings();
    workbenchKeybindingService.setDynamicCommands("models", []);
    workbenchKeybindingService.endRecording();
  });

  afterEach(() => {
    cleanup();
    workbenchKeybindingService.resetAllKeybindings();
    workbenchKeybindingService.setDynamicCommands("models", []);
    workbenchKeybindingService.endRecording();
  });

  it("opens thinking shimmer recorder from menu Pencil button, cancels cleanly on Esc, saves on Enter, and syncs live to Shortcuts Settings", () => {
    render(
      <>
        <TitleBar onPlaceholder={vi.fn()} onNewSession={vi.fn()} />
        <ShortcutsSettingsPage />
      </>,
    );

    // RefreshButton replaces the command count indicator on Keyboard Shortcuts
    expect(screen.getByTestId("shortcuts-refresh-btn")).toBeTruthy();
    expect(screen.queryByTestId("shortcuts-match-count")).toBeNull();

    // Open File menu
    fireEvent.click(screen.getByRole("button", { name: "File" }));
    const editBtn = screen.getByTestId("menu-edit-workbench.action.newChat");
    expect(editBtn).toBeTruthy();

    // Click Pencil -> opens inline KeybindingRecorder with Thinking shimmer (.ob-shining-text)
    fireEvent.click(editBtn);
    const preview = screen.getByTestId("keybinding-recorder-preview");
    expect(preview.className).toContain("ob-shining-text");

    // Esc cancels recording without closing File menu
    fireEvent.keyDown(window, { key: "Escape", bubbles: true, cancelable: true });
    expect(screen.queryByTestId("keybinding-recorder-preview")).toBeNull();
    expect(screen.getByRole("menu")).toBeTruthy();
    expect(screen.getByTestId("shortcut-key-workbench.action.newChat").textContent).toBe("Ctrl+N");

    // Re-open recorder on New Chat, press Ctrl+Alt+J then Enter
    fireEvent.click(screen.getByTestId("menu-edit-workbench.action.newChat"));
    fireEvent.keyDown(window, {
      key: "j",
      code: "KeyJ",
      ctrlKey: true,
      altKey: true,
      bubbles: true,
      cancelable: true,
    });
    expect(screen.getByTestId("keybinding-recorder-preview").textContent).toBe("Ctrl+Alt+J");
    fireEvent.keyDown(window, { key: "Enter", bubbles: true, cancelable: true });

    // Updated live in both the File menu item AND Keyboard Shortcuts Settings page
    expect(screen.queryByTestId("keybinding-recorder-preview")).toBeNull();
    expect(screen.getByTestId("shortcut-key-workbench.action.newChat").textContent).toBe("Ctrl+Alt+J");
    const menuPopup = screen.getByRole("menu");
    expect(menuPopup.textContent).toContain("Ctrl+Alt+J");
  });

  it("supports hover Pencil shortcut recording across Mode menu (Agent, Plan, Debug, Ask) and dispatches live", async () => {
    const disposeDispatcher = installGlobalKeybindingDispatcher();
    try {
      render(
        <>
          <PermissionPicker />
          <ShortcutsSettingsPage />
        </>,
      );

      fireEvent.click(screen.getByRole("button", { name: "Agent" }));
      expect(screen.getByTestId("permission-mode-option-agent-edit-keybinding")).toBeTruthy();
      expect(screen.getByTestId("permission-mode-option-plan-edit-keybinding")).toBeTruthy();
      expect(screen.getByTestId("permission-mode-option-debug-edit-keybinding")).toBeTruthy();
      expect(screen.getByTestId("permission-mode-option-ask-edit-keybinding")).toBeTruthy();

      fireEvent.click(screen.getByTestId("permission-mode-option-plan-edit-keybinding"));
      expect(screen.getByTestId("keybinding-recorder-preview").className).toContain("ob-shining-text");
      fireEvent.keyDown(window, {
        key: "p",
        code: "KeyP",
        ctrlKey: true,
        altKey: true,
        bubbles: true,
        cancelable: true,
      });
      fireEvent.keyDown(window, { key: "Enter", bubbles: true, cancelable: true });

      expect(screen.getByTestId("shortcut-key-workbench.action.chat.mode.plan").textContent).toBe(
        "Ctrl+Alt+P",
      );

      // Close popup and invoke via keyboard shortcut
      fireEvent.keyDown(window, { key: "Escape", bubbles: true, cancelable: true });
      fireEvent.keyDown(window, {
        key: "p",
        code: "KeyP",
        ctrlKey: true,
        altKey: true,
        bubbles: true,
        cancelable: true,
      });
      await waitFor(() => expect(permissionModeSetMock).toHaveBeenCalledWith("plan"));
    } finally {
      disposeDispatcher();
    }
  });

  it("supports hover Pencil shortcut recording on every Model and Effort option and syncs to ShortcutsSettingsPage", async () => {
    const onModelChange = vi.fn();
    const onThinkingChange = vi.fn();
    const disposeDispatcher = installGlobalKeybindingDispatcher();

    try {
      render(
        <>
          <ModelSelector
            modelId="openrouter/free"
            models={[
              { id: "deepseek", label: "deepseek" },
              { id: "openrouter/free", label: "openrouter/free" },
            ]}
            onModelChange={onModelChange}
            autoMode={false}
            onAutoModeChange={vi.fn()}
            thinkingLevel="xhigh"
            onThinkingChange={onThinkingChange}
          />
          <ShortcutsSettingsPage />
        </>,
      );

      const modelTrigger = screen.getByRole("button", { name: "Select model" });
      fireEvent.pointerDown(modelTrigger, { button: 0, ctrlKey: false });
      expect(await screen.findByTestId("model-option-deepseek-edit-keybinding")).toBeTruthy();
      expect(screen.getByTestId("model-option-openrouter/free-edit-keybinding")).toBeTruthy();

      fireEvent.click(screen.getByTestId("model-option-deepseek-edit-keybinding"));
      expect(screen.getByTestId("keybinding-recorder-preview").className).toContain("ob-shining-text");
      fireEvent.keyDown(window, {
        key: "1",
        code: "Digit1",
        ctrlKey: true,
        altKey: true,
        bubbles: true,
        cancelable: true,
      });
      fireEvent.keyDown(window, { key: "Enter", bubbles: true, cancelable: true });

      expect(screen.getByTestId("shortcut-key-workbench.action.chat.model:deepseek").textContent).toBe(
        "Ctrl+Alt+1",
      );

      // Dispatch keyboard shortcut to select model
      fireEvent.keyDown(window, {
        key: "1",
        code: "Digit1",
        ctrlKey: true,
        altKey: true,
        bubbles: true,
        cancelable: true,
      });
      expect(onModelChange).toHaveBeenCalledWith("deepseek");

      // Assign shortcut to Effort -> High directly from Effort submenu Pencil
      const effortTrigger = screen.getByRole("menuitem", { name: /Effort/i });
      fireEvent.click(effortTrigger);
      fireEvent.keyDown(effortTrigger, { key: "ArrowRight", bubbles: true });
      const effortHighEdit = await screen.findByTestId("effort-option-high-edit-keybinding");
      fireEvent.click(effortHighEdit);
      expect(screen.getByTestId("keybinding-recorder-preview").className).toContain("ob-shining-text");
      fireEvent.keyDown(window, {
        key: "h",
        code: "KeyH",
        ctrlKey: true,
        altKey: true,
        bubbles: true,
        cancelable: true,
      });
      fireEvent.keyDown(window, { key: "Enter", bubbles: true, cancelable: true });
      expect(
        screen.getByTestId("shortcut-key-workbench.action.chat.thinking.high").textContent,
      ).toBe("Ctrl+Alt+H");
      fireEvent.keyDown(window, {
        key: "h",
        code: "KeyH",
        ctrlKey: true,
        altKey: true,
        bubbles: true,
        cancelable: true,
      });
      expect(onThinkingChange).toHaveBeenCalledWith("high");
    } finally {
      disposeDispatcher();
    }
  });

  it("supports searching commands, refreshing via RefreshButton, and editing/resetting in ShortcutsSettingsPage", async () => {
    const refreshSpy = vi.spyOn(workbenchKeybindingService, "refreshFromStorage");
    render(<ShortcutsSettingsPage />);

    const refreshBtn = screen.getByTestId("shortcuts-refresh-btn");
    fireEvent.click(refreshBtn);
    await waitFor(() => expect(refreshSpy).toHaveBeenCalledTimes(1));
    refreshSpy.mockRestore();

    const searchInput = await screen.findByTestId("shortcuts-search-input");
    fireEvent.change(searchInput, { target: { value: "Open Settings" } });

    expect(await screen.findByTestId("shortcut-row-workbench.action.openSettings")).toBeTruthy();
    expect(screen.queryByTestId("shortcut-row-workbench.action.newChat")).toBeNull();

    fireEvent.click(screen.getByTestId("shortcut-edit-workbench.action.openSettings"));
    expect(screen.getByTestId("keybinding-recorder-preview").className).toContain("ob-shining-text");
    fireEvent.keyDown(window, {
      key: "p",
      code: "KeyP",
      ctrlKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    fireEvent.keyDown(window, { key: "Enter", bubbles: true, cancelable: true });

    expect(screen.getByTestId("shortcut-key-workbench.action.openSettings").textContent).toBe(
      "Ctrl+Shift+P",
    );

    // Filter with @source:user and reset per-command
    fireEvent.change(searchInput, { target: { value: "@source:user" } });
    expect(screen.getByTestId("shortcut-row-workbench.action.openSettings")).toBeTruthy();
    fireEvent.click(screen.getByTestId("shortcut-reset-workbench.action.openSettings"));
    expect(screen.queryByTestId("shortcut-row-workbench.action.openSettings")).toBeNull();
  });
});

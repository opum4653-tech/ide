// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  COMPUTER_USE_CURSOR_THEMES,
  DEFAULT_AGENT_RUNTIME_CONFIG,
} from "@app/platformAgent/common";
import { AgentsComputerUseCard } from "../AgentsComputerUseCard";

afterEach(() => {
  cleanup();
});

describe("AgentsComputerUseCard", () => {
  it("renders official settings card dropdown with pointer icons and names", () => {
    const onUpdateConfig = vi.fn();
    render(
      <AgentsComputerUseCard
        config={DEFAULT_AGENT_RUNTIME_CONFIG}
        onUpdateConfig={onUpdateConfig}
      />,
    );

    expect(screen.queryByTestId("cursor-scheme-tile-ninsorAgent")).toBeNull();
    const trigger = screen.getByTestId("cursor-scheme-select");
    expect(trigger.getAttribute("role")).toBe("combobox");
    expect(trigger.textContent).toContain(COMPUTER_USE_CURSOR_THEMES[0]!.label);

    fireEvent.click(trigger);

    for (const scheme of COMPUTER_USE_CURSOR_THEMES) {
      expect(screen.getByRole("option", { name: scheme.label })).toBeTruthy();
    }

    fireEvent.click(screen.getByRole("option", { name: "Windows Black" }));

    expect(onUpdateConfig).toHaveBeenCalledWith({
      computerUseCursorTheme: "windowsBlack",
    });
  });
});

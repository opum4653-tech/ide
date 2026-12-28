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
  it("renders all Windows pointer schemes and dispatches config update on scheme click", () => {
    const onUpdateConfig = vi.fn();
    render(
      <AgentsComputerUseCard
        config={DEFAULT_AGENT_RUNTIME_CONFIG}
        onUpdateConfig={onUpdateConfig}
      />,
    );

    for (const scheme of COMPUTER_USE_CURSOR_THEMES) {
      expect(screen.getByTestId(`cursor-scheme-tile-${scheme.id}`)).toBeTruthy();
    }

    const defaultTile = screen.getByTestId("cursor-scheme-tile-ninsorAgent");
    expect(defaultTile.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("combobox")).toBeNull();

    const winBlackTile = screen.getByTestId("cursor-scheme-tile-windowsBlack");
    fireEvent.click(winBlackTile);

    expect(onUpdateConfig).toHaveBeenCalledWith({
      computerUseCursorTheme: "windowsBlack",
    });
  });
});

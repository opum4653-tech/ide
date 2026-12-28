/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import {
  COMPUTER_USE_CURSOR_THEMES,
  DEFAULT_COMPUTER_USE_CURSOR_THEME,
  DEFAULT_AGENT_RUNTIME_CONFIG,
  getComputerUseCursorTheme,
  isComputerUseCursorThemeId,
  normalizeAgentRuntimeConfig,
} from "../../common";

describe("Computer Use cursor themes and runtimeConfig normalization", () => {
  it("provides dedicated agent default plus Windows-style cursor schemes", () => {
    const ids = COMPUTER_USE_CURSOR_THEMES.map((t) => t.id);
    expect(ids).toContain("ninsorAgent");
    expect(ids).toContain("windowsDefault");
    expect(ids).toContain("windowsBlack");
    expect(ids).toContain("windowsInverted");
    expect(ids).toContain("windowsExtraLarge");
    expect(ids).toContain("precisionCrosshair");
    expect(ids).toContain("pointingHand");

    expect(DEFAULT_COMPUTER_USE_CURSOR_THEME).toBe("ninsorAgent");
    expect(isComputerUseCursorThemeId("windowsDefault")).toBe(true);
    expect(isComputerUseCursorThemeId("unknown_scheme")).toBe(false);
    expect(getComputerUseCursorTheme("unknown_scheme").id).toBe("ninsorAgent");
  });

  it("normalizes computerUseCursorTheme safely inside AgentRuntimeConfig", () => {
    expect(DEFAULT_AGENT_RUNTIME_CONFIG.computerUseCursorTheme).toBe("ninsorAgent");
    const updated = normalizeAgentRuntimeConfig({ computerUseCursorTheme: "precisionCrosshair" });
    expect(updated.computerUseCursorTheme).toBe("precisionCrosshair");

    const invalid = normalizeAgentRuntimeConfig({ computerUseCursorTheme: "invalid-cursor" });
    expect(invalid.computerUseCursorTheme).toBe("ninsorAgent");
  });
});

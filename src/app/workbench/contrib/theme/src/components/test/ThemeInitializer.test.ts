// @vitest-environment jsdom

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { afterEach, describe, expect, it } from "vitest";
import { initializeThemeSync } from "../ThemeInitializer";

afterEach(() => {
  window.localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.removeAttribute("data-theme-name");
  document.body.removeAttribute("data-theme");
  document.body.removeAttribute("data-theme-name");
});

describe("initializeThemeSync", () => {
  it("uses dark mode when no appearance preference is saved", () => {
    window.localStorage.clear();

    initializeThemeSync();

    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(document.documentElement.getAttribute("data-theme-name")).toBe("app-dark");
  });

  it("applies an explicitly saved light preference before rendering", () => {
    window.localStorage.setItem("app.theme", "light");

    initializeThemeSync();

    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(document.documentElement.getAttribute("data-theme-name")).toBe("app");
  });
});

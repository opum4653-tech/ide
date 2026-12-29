/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

const tempDirs: string[] = [];
let mockUserDataDir = "";
let mockWorkArea = { x: 0, y: 0, width: 1536, height: 832 };

vi.mock("electron", () => ({
  app: {
    getPath: vi.fn((name: string) => {
      if (name === "userData") return mockUserDataDir;
      return tmpdir();
    }),
  },
  screen: {
    getPrimaryDisplay: vi.fn(() => ({ workArea: mockWorkArea })),
    getDisplayMatching: vi.fn(() => ({ workArea: mockWorkArea })),
  },
}));

import { readWindowState, trackWindowState } from "../windowState";
import { createZoomController, getZoomController, setScaledTitleBarOverlay } from "../zoom";
import { readSavedWindowThemeIsDark, saveWindowThemeIsDark } from "../../../../platform/workspace/theme/electronMain/themeMainService";

describe("official window architecture & state persistence", () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  function makeUserDataDir(): string {
    const dir = mkdtempSync(join(tmpdir(), "nin-winstate-"));
    tempDirs.push(dir);
    mockUserDataDir = dir;
    return dir;
  }

  it("clamps saved bounds to available display workArea", () => {
    const dir = makeUserDataDir();
    mockWorkArea = { x: 0, y: 0, width: 1280, height: 720 };
    writeFileSync(
      join(dir, "windowState.json"),
      JSON.stringify({ x: 3500, y: 2000, width: 1600, height: 900, isMaximized: true }),
      "utf8",
    );

    const state = readWindowState();
    expect(state.width).toBe(1280);
    expect(state.height).toBe(720);
    expect(state.x).toBe(0);
    expect(state.y).toBe(0);
    expect(state.isMaximized).toBe(true);
  });

  it("persists resize, maximize, unmaximize, and close bounds", () => {
    const dir = makeUserDataDir();
    mockWorkArea = { x: 0, y: 0, width: 1920, height: 1040 };
    const handlers = new Map<string, Array<() => void>>();
    let currentBounds = { x: 100, y: 80, width: 1200, height: 760 };
    let maxFlag = false;
    const fakeWin = {
      isDestroyed: () => false,
      isMaximized: () => maxFlag,
      isMinimized: () => false,
      isFullScreen: () => false,
      getBounds: () => currentBounds,
      on(event: string, fn: () => void) {
        const list = handlers.get(event) ?? [];
        list.push(fn);
        handlers.set(event, list);
      },
    };

    trackWindowState(fakeWin as never, { width: 1280, height: 800, isMaximized: false });

    currentBounds = { x: 140, y: 90, width: 1100, height: 700 };
    for (const fn of handlers.get("resize") ?? []) fn();
    maxFlag = true;
    for (const fn of handlers.get("maximize") ?? []) fn();
    for (const fn of handlers.get("close") ?? []) fn();

    const persisted = JSON.parse(readFileSync(join(dir, "windowState.json"), "utf8"));
    expect(persisted).toEqual({
      x: 140,
      y: 90,
      width: 1100,
      height: 700,
      isMaximized: true,
    });
  });

  it("applies titleBarOverlay cross-platform and handles unsupported Linux WM gracefully", () => {
    const calls: unknown[] = [];
    const fakeWin = {
      isDestroyed: () => false,
      webContents: { getZoomFactor: () => 1.25 },
      setTitleBarOverlay(opts: unknown) {
        calls.push(opts);
      },
    };
    expect(setScaledTitleBarOverlay(fakeWin as never, "#181818", "#cccccc")).toBe(true);
    expect(calls[0]).toEqual({ color: "#181818", symbolColor: "#cccccc", height: 40 });
    expect(setScaledTitleBarOverlay(fakeWin as never)).toBe(true);
    expect(calls[1]).toEqual({ color: "#181818", symbolColor: "#cccccc", height: 40 });

    const throwingWin = {
      isDestroyed: () => false,
      webContents: { getZoomFactor: () => 1 },
      setTitleBarOverlay() {
        throw new Error("Unsupported on WM");
      },
    };
    expect(setScaledTitleBarOverlay(throwingWin as never, "#ffffff", "#3b3b3b")).toBe(false);
  });

  it("enforces VS Code BrowserWindow configuration with zero inline hex color literals", () => {
    const windowDir = dirname(fileURLToPath(import.meta.url));
    const mainWinPath = resolve(windowDir, "../mainWindow.ts");
    const zoomPath = resolve(windowDir, "../zoom.ts");
    const workbenchHtmlPath = resolve(windowDir, "../../../electronBrowser/workbench.html");
    const workbenchCssPath = resolve(windowDir, "../../../electronBrowser/workbench.css");
    const content = readFileSync(mainWinPath, "utf8");
    const zoomContent = readFileSync(zoomPath, "utf8");
    const html = readFileSync(workbenchHtmlPath, "utf8");
    const css = readFileSync(workbenchCssPath, "utf8");
    expect(content).toContain('titleBarStyle: "hidden"');
    expect(content).toContain("titleBarOverlay:");
    expect(content).toContain("show: false,");
    expect(content).toContain("paintWhenInitiallyHidden: true,");
    expect(content).toContain("ready-to-show");
    expect(content).toContain("getWindowThemeColors");
    expect(content).toContain("experimentalDarkMode:");
    expect(content).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(zoomContent).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(content).not.toMatch(/\bthickFrame\s*:\s*false\b/);
    expect(content).not.toContain("installDragRegion");
    expect(content).not.toContain("attachFramelessWindow");
    expect(html).not.toContain("splash-loader");
    expect(html).not.toContain("app-splash-bar");
    expect(html).not.toContain("app-splash-track");
    expect(html).toContain("data-splash-greeting");
    expect(html).toContain("data-splash-brand");
    expect(html).toContain('id="app-splash-logo"');
    expect(html).not.toMatch(/<script\b(?![^>]*\bsrc=)[^>]*>/i);
    expect(css).not.toContain("#splash-loader");
    expect(css).not.toContain("#app-splash-bar");
    expect(css).toContain('@import "animate.css";');
    expect(css).toContain(".ob-shining-text");
    expect(css).not.toContain("@keyframes");
  });

  it("shares a single ZoomController per WebContents so appMenu reuses mainWindow zoom state", () => {
    makeUserDataDir();
    let zoomLevel = 0;
    const onZoomApplied = vi.fn();
    const fakeContents = {
      setZoomLevel(next: number) {
        zoomLevel = next;
      },
    };
    const primary = createZoomController(fakeContents as never, onZoomApplied);
    const secondary = getZoomController(fakeContents as never) ?? createZoomController(fakeContents as never);
    expect(secondary).toBe(primary);
    expect(secondary.zoomIn()).toBe(1);
    expect(zoomLevel).toBe(1);
    expect(onZoomApplied).toHaveBeenCalledTimes(2);
  });

  it("defaults saved startup theme to dark and persists light/dark switches", () => {
    makeUserDataDir();
    expect(readSavedWindowThemeIsDark()).toBe(true);
    saveWindowThemeIsDark(false);
    expect(readSavedWindowThemeIsDark()).toBe(false);
    saveWindowThemeIsDark(true);
    expect(readSavedWindowThemeIsDark()).toBe(true);
  });
});

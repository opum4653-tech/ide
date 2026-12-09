/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { app, screen, type BrowserWindow, type Rectangle } from "electron";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface SavedWindowState {
  x?: number;
  y?: number;
  width: number;
  height: number;
  isMaximized: boolean;
}

const DEFAULT_WIDTH = 1280;
const DEFAULT_HEIGHT = 800;
const MIN_WIDTH = 680;
const MIN_HEIGHT = 440;

const WINDOW_STATE_FILE = () => join(app.getPath("userData"), "windowState.json");

function ensureVisibleOnDisplay(bounds: Partial<Rectangle>): { x?: number; y?: number; width: number; height: number } {
  const width =
    typeof bounds.width === "number" && Number.isFinite(bounds.width)
      ? Math.max(MIN_WIDTH, Math.round(bounds.width))
      : DEFAULT_WIDTH;
  const height =
    typeof bounds.height === "number" && Number.isFinite(bounds.height)
      ? Math.max(MIN_HEIGHT, Math.round(bounds.height))
      : DEFAULT_HEIGHT;

  if (typeof bounds.x !== "number" || !Number.isFinite(bounds.x) || typeof bounds.y !== "number" || !Number.isFinite(bounds.y)) {
    const primary = screen.getPrimaryDisplay().workArea;
    return {
      width: Math.min(width, primary.width),
      height: Math.min(height, primary.height),
    };
  }

  const candidate: Rectangle = {
    x: Math.round(bounds.x),
    y: Math.round(bounds.y),
    width,
    height,
  };
  const workArea = screen.getDisplayMatching(candidate).workArea;
  const clampedWidth = Math.min(width, workArea.width);
  const clampedHeight = Math.min(height, workArea.height);
  const maxX = workArea.x + Math.max(0, workArea.width - clampedWidth);
  const maxY = workArea.y + Math.max(0, workArea.height - clampedHeight);
  return {
    x: Math.min(Math.max(candidate.x, workArea.x), maxX),
    y: Math.min(Math.max(candidate.y, workArea.y), maxY),
    width: clampedWidth,
    height: clampedHeight,
  };
}

export function readWindowState(): SavedWindowState {
  try {
    const file = WINDOW_STATE_FILE();
    if (!existsSync(file)) {
      return { width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT, isMaximized: false };
    }
    const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<SavedWindowState>;
    const fitted = ensureVisibleOnDisplay(parsed);
    return {
      ...fitted,
      isMaximized: Boolean(parsed.isMaximized),
    };
  } catch {
    return { width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT, isMaximized: false };
  }
}

function writeWindowState(state: SavedWindowState): void {
  try {
    writeFileSync(WINDOW_STATE_FILE(), JSON.stringify(state, null, 2), "utf8");
  } catch {
    // Window state persistence must never block window lifecycle operations.
  }
}

export function trackWindowState(win: BrowserWindow, initial: SavedWindowState): void {
  let state: SavedWindowState = { ...initial };
  let saveTimer: ReturnType<typeof setTimeout> | null = null;

  const scheduleSave = () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      writeWindowState(state);
    }, 250);
  };

  const captureNormalBounds = () => {
    if (win.isDestroyed() || win.isMaximized() || win.isMinimized() || win.isFullScreen()) return;
    const b = win.getBounds();
    state = {
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      isMaximized: false,
    };
    scheduleSave();
  };

  win.on("move", captureNormalBounds);
  win.on("resize", captureNormalBounds);
  win.on("maximize", () => {
    state = { ...state, isMaximized: true };
    scheduleSave();
  });
  win.on("unmaximize", () => {
    state = { ...state, isMaximized: false };
    captureNormalBounds();
  });
  win.on("close", () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (!win.isDestroyed() && !win.isFullScreen()) {
      const isMax = win.isMaximized();
      if (!isMax && !win.isMinimized()) {
        const b = win.getBounds();
        state = { x: b.x, y: b.y, width: b.width, height: b.height, isMaximized: false };
      } else {
        state = { ...state, isMaximized: isMax };
      }
      writeWindowState(state);
    }
  });
}

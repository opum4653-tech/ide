/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { app, type BrowserWindow, type WebContents } from "electron";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ZOOM_MIN = -8;
const ZOOM_MAX = 5;
const BASE_TITLEBAR_HEIGHT = 32;
const ZOOM_FILE = () => join(app.getPath("userData"), "ninide.zoom.json");

const overlayColorsByWindow = new WeakMap<BrowserWindow, { color: string; symbolColor: string }>();

export function setScaledTitleBarOverlay(
  win: BrowserWindow,
  color?: string,
  symbolColor?: string,
): boolean {
  // Windows & Linux use a true frameless window with custom React titlebar controls;
  // only macOS uses hidden titlebar overlay styling.
  if (win.isDestroyed() || process.platform !== "darwin") return false;
  const prev = overlayColorsByWindow.get(win) ?? { color: "#00000000", symbolColor: "#ffffff" };
  const next = {
    color: color ?? prev.color,
    symbolColor: symbolColor ?? prev.symbolColor,
  };
  overlayColorsByWindow.set(win, next);
  try {
    const factor = win.webContents.getZoomFactor();
    win.setTitleBarOverlay({
      color: next.color,
      symbolColor: next.symbolColor,
      height: Math.max(20, Math.round(BASE_TITLEBAR_HEIGHT * factor)),
    });
    return true;
  } catch {
    return false;
  }
}

export interface ZoomController {
  get(): number;
  set(level: number): number;
  zoomIn(): number;
  zoomOut(): number;
  reset(): number;
}

export function createZoomController(
  contents: WebContents,
  onZoomApplied?: () => void,
): ZoomController {
  let zoomLevel = readZoomLevel();
  contents.setZoomLevel(zoomLevel);
  onZoomApplied?.();

  const set = (level: number): number => {
    zoomLevel = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, level));
    contents.setZoomLevel(zoomLevel);
    onZoomApplied?.();
    persistZoomLevel(zoomLevel);
    return zoomLevel;
  };

  return {
    get: () => zoomLevel,
    set,
    zoomIn: () => set(zoomLevel + 1),
    zoomOut: () => set(zoomLevel - 1),
    reset: () => set(0),
  };
}

function readZoomLevel(): number {
  try {
    const file = ZOOM_FILE();
    if (!existsSync(file)) return 0;
    const value = JSON.parse(readFileSync(file, "utf8")) as { zoomLevel?: unknown };
    return typeof value.zoomLevel === "number" && Number.isFinite(value.zoomLevel)
      ? Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, value.zoomLevel))
      : 0;
  } catch {
    return 0;
  }
}

function persistZoomLevel(zoomLevel: number): void {
  try {
    writeFileSync(ZOOM_FILE(), JSON.stringify({ zoomLevel }, null, 2), "utf8");
  } catch {
    // Zoom state must remain usable when persistence is unavailable.
  }
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { BrowserWindow, nativeTheme, screen } from "electron";
import type {
  ComputerUseCursorThemeId,
  ComputerUseOverlayUpdate,
} from "../../../../platform/agent/common/contracts/computerUse";
import {
  DEFAULT_COMPUTER_USE_CURSOR_THEME,
  isComputerUseCursorThemeId,
} from "../../../../platform/agent/common/contracts/cursorThemes";
import { getAgentRuntimeConfig } from "../../../../platform/agent/node/agent/agentRuntimeConfig";
import { readSavedWindowThemeIsDark } from "../../../../platform/workspace/theme/electronMain/themeMainService";
import { getComputerUseOverlayBootConfig } from "./overlayBoot";

let overlayWindow: BrowserWindow | null = null;
let lastCursorPayload: {
  visible: boolean;
  x?: number;
  y?: number;
} = { visible: false };
let activeCursorThemeId: ComputerUseCursorThemeId | null = null;

function resolveSavedIsDark(): boolean {
  try {
    return readSavedWindowThemeIsDark();
  } catch {
    return nativeTheme.shouldUseDarkColors;
  }
}

function resolveCursorThemeId(): ComputerUseCursorThemeId {
  if (activeCursorThemeId) return activeCursorThemeId;
  try {
    const id = getAgentRuntimeConfig().computerUseCursorTheme;
    if (isComputerUseCursorThemeId(id)) {
      activeCursorThemeId = id;
      return id;
    }
  } catch {
    // Fallback to default scheme before runtime storage is ready
  }
  return DEFAULT_COMPUTER_USE_CURSOR_THEME;
}

export function getCursorOverlayState() {
  const bounds = overlayWindow && !overlayWindow.isDestroyed() ? overlayWindow.getBounds() : getVirtualDesktopBounds();
  return {
    visible: lastCursorPayload.visible,
    ...(typeof lastCursorPayload.x === "number" ? { x: lastCursorPayload.x - bounds.x } : {}),
    ...(typeof lastCursorPayload.y === "number" ? { y: lastCursorPayload.y - bounds.y } : {}),
    themeId: resolveCursorThemeId(),
    isDark: resolveSavedIsDark(),
  };
}

export function syncCursorOverlayTheme(themeId?: string | null): void {
  if (isComputerUseCursorThemeId(themeId)) {
    activeCursorThemeId = themeId;
  }
  if (overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isVisible()) {
    overlayWindow.webContents.send("computerUse:cursor-event", getCursorOverlayState());
  }
}

function getVirtualDesktopBounds(): { x: number; y: number; width: number; height: number } {
  const displays = screen.getAllDisplays();
  if (displays.length === 0) return { x: 0, y: 0, width: 1920, height: 1080 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const d of displays) {
    minX = Math.min(minX, d.bounds.x);
    minY = Math.min(minY, d.bounds.y);
    maxX = Math.max(maxX, d.bounds.x + d.bounds.width);
    maxY = Math.max(maxY, d.bounds.y + d.bounds.height);
  }
  return { x: minX, y: minY, width: Math.max(100, maxX - minX), height: Math.max(100, maxY - minY) };
}

async function ensureOverlayWindow(): Promise<BrowserWindow | null> {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    return overlayWindow;
  }
  const boot = getComputerUseOverlayBootConfig();
  if (!boot) return null;

  const isDark = resolveSavedIsDark();
  const bounds = getVirtualDesktopBounds();
  overlayWindow = new BrowserWindow({
    ...bounds,
    transparent: true,
    frame: false,
    focusable: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    alwaysOnTop: true,
    webPreferences: {
      preload: boot.preloadPath,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      additionalArguments: [`--app-initial-theme=${isDark ? "dark" : "light"}`],
    },
  });
  overlayWindow.setContentProtection(true);
  overlayWindow.setIgnoreMouseEvents(true, { forward: true });
  overlayWindow.setAlwaysOnTop(true, "screen-saver");
  overlayWindow.on("closed", () => {
    overlayWindow = null;
  });
  await overlayWindow.loadURL(`${boot.rendererUrl}?view=cursor`);
  return overlayWindow;
}

export async function updateCursorOverlay(update: ComputerUseOverlayUpdate): Promise<void> {
  if (!update.visible || typeof update.x !== "number" || typeof update.y !== "number") {
    lastCursorPayload = { visible: false };
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.webContents.send("computerUse:cursor-event", getCursorOverlayState());
      overlayWindow.hide();
    }
    return;
  }
  lastCursorPayload = { visible: true, x: update.x, y: update.y };
  const win = await ensureOverlayWindow();
  if (!win || win.isDestroyed()) return;
  const bounds = getVirtualDesktopBounds();
  win.setBounds(bounds);
  if (!win.isVisible()) {
    win.showInactive();
  }
  win.webContents.send("computerUse:cursor-event", getCursorOverlayState());
}

export function disposeCursorOverlay(): void {
  lastCursorPayload = { visible: false };
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.destroy();
  }
  overlayWindow = null;
}

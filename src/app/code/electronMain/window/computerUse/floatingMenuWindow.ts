/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { BrowserWindow, nativeTheme, screen } from "electron";
import type { ComputerUseOverlayUpdate } from "../../../../platform/agent/common/contracts/computerUse";
import { readSavedWindowThemeIsDark } from "../../../../platform/workspace/theme/electronMain/themeMainService";
import { getComputerUseOverlayBootConfig } from "./overlayBoot";

const DEFAULT_SIZE = 44;
const GAZE_POLL_MS = 33;

let floatingMenuWindow: BrowserWindow | null = null;
let stopCallback: (() => void) | null = null;
let savedPosition: { x: number; y: number } | null = null;
let gazeTimer: ReturnType<typeof setInterval> | null = null;

let companionState = {
  active: false,
  working: false,
  status: "idle",
};

export function setFloatingMenuStopHandler(cb: (() => void) | null): void {
  stopCallback = cb;
}

function resolveSavedIsDark(): boolean {
  try {
    return readSavedWindowThemeIsDark();
  } catch {
    return nativeTheme.shouldUseDarkColors;
  }
}

function computeGazeVector(): { lookX: number; lookY: number } {
  if (!floatingMenuWindow || floatingMenuWindow.isDestroyed()) {
    return { lookX: 0, lookY: 0 };
  }
  const b = floatingMenuWindow.getBounds();
  const cursor = screen.getCursorScreenPoint();
  const dx = cursor.x - (b.x + b.width / 2);
  const dy = cursor.y - (b.y + b.height / 2);
  const dist = Math.hypot(dx, dy);
  if (!Number.isFinite(dist) || dist < 3) {
    return { lookX: 0, lookY: 0 };
  }
  const factor = Math.min(1, dist / 150);
  return {
    lookX: (dx / dist) * factor,
    lookY: (dy / dist) * factor,
  };
}

export function getCompanionState() {
  return {
    ...companionState,
    ...computeGazeVector(),
    isDark: resolveSavedIsDark(),
  };
}

export function syncFloatingCompanionTheme(): void {
  pushCompanionState();
}

function pushCompanionState(): void {
  if (!floatingMenuWindow || floatingMenuWindow.isDestroyed() || !floatingMenuWindow.isVisible()) {
    return;
  }
  floatingMenuWindow.webContents.send("computerUse:companion-event", getCompanionState());
}

function startGazePolling(): void {
  if (gazeTimer) return;
  gazeTimer = setInterval(() => {
    if (!floatingMenuWindow || floatingMenuWindow.isDestroyed() || !floatingMenuWindow.isVisible()) {
      stopGazePolling();
      return;
    }
    pushCompanionState();
  }, GAZE_POLL_MS);
  gazeTimer.unref?.();
}

function stopGazePolling(): void {
  if (gazeTimer) {
    clearInterval(gazeTimer);
    gazeTimer = null;
  }
}

async function ensureFloatingMenuWindow(): Promise<BrowserWindow | null> {
  if (floatingMenuWindow && !floatingMenuWindow.isDestroyed()) {
    return floatingMenuWindow;
  }
  const boot = getComputerUseOverlayBootConfig();
  if (!boot) return null;

  const isDark = resolveSavedIsDark();
  const workArea = screen.getPrimaryDisplay().workArea;
  const x = savedPosition?.x ?? Math.round(workArea.x + workArea.width - DEFAULT_SIZE - 28);
  const y = savedPosition?.y ?? Math.round(workArea.y + workArea.height - DEFAULT_SIZE - 28);
  savedPosition = { x, y };

  floatingMenuWindow = new BrowserWindow({
    x,
    y,
    width: DEFAULT_SIZE,
    height: DEFAULT_SIZE,
    minWidth: DEFAULT_SIZE,
    minHeight: DEFAULT_SIZE,
    maxWidth: DEFAULT_SIZE,
    maxHeight: DEFAULT_SIZE,
    transparent: true,
    frame: false,
    focusable: false,
    resizable: false,
    movable: true,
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
  floatingMenuWindow.setContentProtection(true);
  floatingMenuWindow.setAlwaysOnTop(true, "screen-saver");
  floatingMenuWindow.setMinimumSize(DEFAULT_SIZE, DEFAULT_SIZE);
  floatingMenuWindow.setMaximumSize(DEFAULT_SIZE, DEFAULT_SIZE);

  floatingMenuWindow.on("will-resize", (event) => {
    event.preventDefault();
  });
  floatingMenuWindow.on("moved", () => {
    if (floatingMenuWindow && !floatingMenuWindow.isDestroyed()) {
      const [px, py] = floatingMenuWindow.getPosition();
      savedPosition = { x: px, y: py };
    }
  });
  floatingMenuWindow.on("closed", () => {
    stopGazePolling();
    floatingMenuWindow = null;
  });

  await floatingMenuWindow.loadURL(`${boot.rendererUrl}?view=companion`);
  return floatingMenuWindow;
}

export function moveCompanionWindow(deltaX: number, deltaY: number): void {
  if (!floatingMenuWindow || floatingMenuWindow.isDestroyed()) return;
  const base = savedPosition ?? (() => {
    const [px, py] = floatingMenuWindow.getPosition();
    return { x: px, y: py };
  })();
  const nextX = Math.round(base.x + deltaX);
  const nextY = Math.round(base.y + deltaY);
  savedPosition = { x: nextX, y: nextY };
  // Use setBounds with explicit fixed width/height instead of setPosition to prevent
  // Windows DPI EnclosingRect rounding from progressively enlarging the window on drag.
  floatingMenuWindow.setBounds({
    x: nextX,
    y: nextY,
    width: DEFAULT_SIZE,
    height: DEFAULT_SIZE,
  });
}

export function resizeCompanionWindow(_delta: number): void {
  if (!floatingMenuWindow || floatingMenuWindow.isDestroyed()) return;
  const pos = savedPosition ?? (() => {
    const [px, py] = floatingMenuWindow.getPosition();
    return { x: px, y: py };
  })();
  floatingMenuWindow.setBounds({
    x: pos.x,
    y: pos.y,
    width: DEFAULT_SIZE,
    height: DEFAULT_SIZE,
  });
}

export function triggerCompanionStop(): void {
  companionState = { active: false, working: false, status: "stopped" };
  pushCompanionState();
  stopCallback?.();
}

export function dismissFloatingCompanion(): void {
  stopGazePolling();
  companionState = { active: false, working: false, status: "idle" };
  if (floatingMenuWindow && !floatingMenuWindow.isDestroyed()) {
    floatingMenuWindow.hide();
  }
}

export async function updateFloatingMenuOverlay(update: ComputerUseOverlayUpdate): Promise<void> {
  const status = String(update.status ?? (update.visible ? "working" : "idle"));
  const working =
    Boolean(update.visible) &&
    (status === "observing" || status === "acting" || status === "working" || status === "running");

  companionState = {
    active: Boolean(update.visible),
    working,
    status,
  };

  if (!update.visible && (!floatingMenuWindow || floatingMenuWindow.isDestroyed() || !floatingMenuWindow.isVisible())) {
    return;
  }

  const win = await ensureFloatingMenuWindow();
  if (!win || win.isDestroyed()) return;
  if (!win.isVisible()) {
    win.showInactive();
  }
  startGazePolling();
  pushCompanionState();
}

export function disposeFloatingMenuOverlay(): void {
  stopGazePolling();
  if (floatingMenuWindow && !floatingMenuWindow.isDestroyed()) {
    floatingMenuWindow.destroy();
  }
  floatingMenuWindow = null;
}

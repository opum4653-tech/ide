/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { app, BrowserWindow, shell, type BrowserWindowConstructorOptions } from "electron";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { APP_BRAND_NAME } from "@app/platform/appVersion";
import { RENDERER_SCHEME } from "./rendererProtocol";
import { getWindowThemeColors, readSavedWindowThemeIsDark } from "../../../platform/workspace/theme/electronMain/themeMainService";
import { writeTerminalDiagnostic } from "../diagnostics/stallWatchdog";
import { getDiagnosticsLogPath, recordDiagnostic } from "../diagnostics/flightRecorder";
import { writeIncidentReport } from "../diagnostics/incidentWriter";
import { createZoomController, setScaledTitleBarOverlay } from "./zoom";
import { readWindowState, trackWindowState } from "./windowState";

export interface CreateMainWindowOptions {
  preloadPath: string;
  rendererIndex: string;
  rendererUrl: string;
  perfTraceMark: (label: string, payload?: Record<string, unknown>) => void;
  notifyBridgeUnavailable: (reason: string) => void;
}

export function createMainWindow(opts: CreateMainWindowOptions): BrowserWindow {
  const { preloadPath, rendererIndex, rendererUrl, perfTraceMark, notifyBridgeUnavailable } = opts;
  const appIconPath = app.isPackaged
    ? process.platform === "win32" && existsSync(join(process.resourcesPath, "app-icon.ico"))
      ? join(process.resourcesPath, "app-icon.ico")
      : join(process.resourcesPath, "app-icon.png")
    : join(app.getAppPath(), "build", "icon.png");

  perfTraceMark("window-create", { phase: "before-construct" });
  const isMac = process.platform === "darwin";
  const savedIsDark = readSavedWindowThemeIsDark();
  const themeColors = getWindowThemeColors(savedIsDark);
  const initialOverlayColor = isMac ? themeColors.transparent : themeColors.titleBarBackground;
  const initialSymbolColor = isMac ? themeColors.foregroundColor : themeColors.symbolColor;
  const savedState = readWindowState();
  // Match Microsoft VS Code's defaultBrowserWindowOptions (windows.ts):
  // - frame: false on Windows/Linux alongside titleBarStyle: "hidden" + titleBarOverlay
  // - experimentalDarkMode: true so DWM paints a dark frame immediately
  // - show: !isMaximized (maximize + show synchronously BEFORE loadFile via applyState pattern)
  // - v8CacheOptions: "bypassHeatCheck" for fast renderer startup
  const windowOptions: BrowserWindowConstructorOptions & { experimentalDarkMode?: boolean } = {
    ...(savedState.x !== undefined && savedState.y !== undefined
      ? { x: savedState.x, y: savedState.y }
      : {}),
    width: savedState.width,
    height: savedState.height,
    minWidth: 680,
    minHeight: 440,
    title: APP_BRAND_NAME,
    icon: appIconPath,
    backgroundColor: themeColors.backgroundColor,
    titleBarStyle: "hidden",
    ...(isMac ? {} : { frame: false }),
    titleBarOverlay: {
      color: initialOverlayColor,
      symbolColor: initialSymbolColor,
      height: 32,
    },
    show: !savedState.isMaximized,
    experimentalDarkMode: savedIsDark,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      disableHtmlFullscreenWindowResize: true,
      v8CacheOptions: "bypassHeatCheck",
      additionalArguments: [`--app-initial-theme=${savedIsDark ? "dark" : "light"}`],
    },
  };
  const win = new BrowserWindow(windowOptions);

  setScaledTitleBarOverlay(win, initialOverlayColor, initialSymbolColor);
  const zoomController = createZoomController(win.webContents, () => {
    setScaledTitleBarOverlay(win);
  });

  // Match Microsoft VS Code's applyState() (windowImpl.ts):
  // Maximize and show BEFORE loadFile() so Chromium allocates its first surface
  // at the full maximized size instead of resizing a smaller buffer mid-frame.
  let shown = false;
  if (savedState.isMaximized) {
    win.maximize();
    win.show();
    shown = true;
  } else {
    shown = win.isVisible();
  }

  let loadFailureShown = false;
  const showFailurePage = (title: string, message: string) => {
    if (loadFailureShown || win.isDestroyed()) return;
    loadFailureShown = true;
    const escapeHtml = (value: string) =>
      value.replace(
        /[&<>"']/g,
        (character) =>
          ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ?? character,
      );
    const escapedTitle = escapeHtml(title);
    const escapedMessage = escapeHtml(message);
    const diagLogPath = getDiagnosticsLogPath() ?? app.getPath("logs");
    const escapedLogPath = escapeHtml(String(diagLogPath));
    const failurePage = `<!doctype html><meta charset="utf-8"><title>${escapedTitle}</title><style>body{margin:0;padding:32px;background:${themeColors.backgroundColor};color:${themeColors.foregroundColor};font:14px/1.6 -apple-system,BlinkMacSystemFont,sans-serif}main{max-width:820px;margin:8vh auto;padding:28px;border:1px solid ${themeColors.borderColor};border-radius:12px;background:${themeColors.surfaceColor}}h1{font-size:20px;margin:0 0 12px}pre{white-space:pre-wrap;word-break:break-word;color:${themeColors.mutedColor}}code{font-family:monospace}</style><main><h1>${escapedTitle}</h1><pre>${escapedMessage}</pre><p>Diagnostic log saved at: <code>${escapedLogPath}</code></p><p>Open View -> Toggle Developer Tools or press the shortcut to inspect renderer errors, then reload.</p></main>`;
    void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(failurePage)}`);
    showWindow();
  };
  const showWindow = () => {
    if (shown || win.isDestroyed()) return;
    shown = true;
    if (savedState.isMaximized) {
      win.maximize();
    }
    win.show();
  };

  win.webContents.once("dom-ready", () => {
    perfTraceMark("window-dom-ready");
  });
  win.once("ready-to-show", () => {
    perfTraceMark("window-ready");
    showWindow();
  });
  win.webContents.once("did-finish-load", () => {
    perfTraceMark("window-resources-ready");
  });
  win.webContents.once("paint", () => {
    perfTraceMark("first-paint");
  });

  const readyShowTimeout = setTimeout(() => {
    if (!shown && !win.isDestroyed()) {
      perfTraceMark("window-ready-timeout-fallback");
      showWindow();
    }
  }, 5000);
  win.once("closed", () => clearTimeout(readyShowTimeout));
  win.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL) => {
    console.error(
      `[app-pi] renderer failed to load (${errorCode}): ${errorDescription} ${validatedURL}`,
    );
    recordDiagnostic({
      level: "error",
      category: "renderer",
      message: `renderer did-fail-load (${errorCode}): ${errorDescription}`,
      meta: { errorCode, validatedURL },
    });
    showFailurePage(
      `${APP_BRAND_NAME} failed to load`,
      `${APP_BRAND_NAME} renderer failed to load\n\n${errorDescription} (${errorCode})\n${validatedURL}`,
    );
  });
  let consoleBurstCount = 0;
  let consoleBurstWindowStart = 0;
  win.webContents.on("console-message", (details) => {
    const { level, message, lineNumber, sourceId } = details;
    if (level !== "warning" && level !== "error") return;
    const now = Date.now();
    if (now - consoleBurstWindowStart > 10_000) {
      consoleBurstWindowStart = now;
      consoleBurstCount = 0;
    }
    consoleBurstCount += 1;
    console.warn(`[app-pi] renderer console level=${level} ${sourceId}:${lineNumber} ${message}`);
    if (consoleBurstCount <= 25 && !message.includes("diagnostics:record")) {
      recordDiagnostic({
        level: level === "error" ? "error" : "warn",
        category: "renderer",
        message: `console[${level}] ${sourceId}:${lineNumber} ${message}`,
      });
    }
  });
  win.webContents.on("before-input-event", (event, input) => {
    const zoomModifier = process.platform === "darwin" ? input.meta : input.control;
    if (zoomModifier) {
      const key = input.key.toLowerCase();
      if (key === "+" || key === "=" || input.code === "Equal") {
        event.preventDefault();
        zoomController.zoomIn();
        return;
      }
      if (key === "-" || key === "_" || input.code === "Minus") {
        event.preventDefault();
        zoomController.zoomOut();
        return;
      }
      if (key === "0") {
        event.preventDefault();
        zoomController.reset();
        return;
      }
    }
    const isPlatformDevToolsShortcut =
      process.platform === "darwin"
        ? input.key.toLowerCase() === "i" && input.alt && input.meta
        : input.key.toLowerCase() === "i" && input.control && input.shift;
    if (input.key === "F12" || isPlatformDevToolsShortcut) {
      event.preventDefault();
      const contents = win.webContents;
      if (contents.isDevToolsOpened()) contents.closeDevTools();
      else contents.openDevTools({ mode: "detach", activate: true });
    }
  });
  win.webContents.on("zoom-changed", (_event, zoomDirection) => {
    if (zoomDirection === "in") zoomController.zoomIn();
    else if (zoomDirection === "out") zoomController.zoomOut();
  });
  win.webContents.on("preload-error", (_event, preload, error) => {
    console.error(`[app-pi] preload failed: ${preload}`, error);
    writeIncidentReport({
      kind: "preload.error",
      summary: `Preload failed (${preload}): ${String(error)}`,
      category: "crash",
      stack: error instanceof Error ? error.stack : undefined,
      meta: { preload },
    });
    showFailurePage(
      `${APP_BRAND_NAME} bridge failed to load`,
      `Electron preload bridge unavailable\n\n${preload}\n${String(error)}`,
    );
    notifyBridgeUnavailable("preload-error");
  });
  let unresponsiveStartedAt: number | null = null;
  win.on("unresponsive", () => {
    unresponsiveStartedAt = Date.now();
    writeTerminalDiagnostic("app-freeze", "BrowserWindow became UNRESPONSIVE (UI thread blocked)");
    writeIncidentReport({
      kind: "window.unresponsive",
      summary: "BrowserWindow became UNRESPONSIVE (Electron/Renderer UI thread blocked > 5s)",
      category: "freeze",
    });
  });
  win.on("responsive", () => {
    const blockedMs = unresponsiveStartedAt ? Date.now() - unresponsiveStartedAt : undefined;
    unresponsiveStartedAt = null;
    writeTerminalDiagnostic(
      "app-freeze",
      `BrowserWindow became responsive again${blockedMs ? ` after ${blockedMs}ms` : ""}`,
    );
    recordDiagnostic({
      level: "warn",
      category: "freeze",
      message: "BrowserWindow became responsive again",
      ...(blockedMs !== undefined ? { durationMs: blockedMs } : {}),
      immediate: true,
    });
  });
  win.webContents.on("render-process-gone", (_event, details) => {
    if (details.reason === "killed" && details.exitCode === -1073741510) return;
    writeTerminalDiagnostic("app-crash", "Renderer process gone", {
      reason: details.reason,
      exitCode: details.exitCode,
    });
    writeIncidentReport({
      kind: "renderer.gone",
      summary: `Renderer process exited unexpectedly: reason=${details.reason} exitCode=${details.exitCode}`,
      category: "crash",
      meta: { reason: details.reason, exitCode: details.exitCode },
      bypassCooldown: true,
    });
    console.error("[app-pi] renderer process gone:", details);
    if (details.reason !== "clean-exit") {
      showFailurePage(
        `${APP_BRAND_NAME} renderer stopped`,
        `Renderer process exited unexpectedly.\n\nreason=${details.reason}\nexitCode=${details.exitCode}`,
      );
    }
    notifyBridgeUnavailable(`render-process-gone:${details.reason ?? "unknown"}`);
  });
  win.setTitle(APP_BRAND_NAME);

  win.webContents.on("will-navigate", (event, url) => {
    let parsed: URL | null = null;
    try {
      parsed = new URL(url);
    } catch {
      parsed = null;
    }
    const isOwnDocument =
      parsed?.protocol === `${RENDERER_SCHEME}:` && parsed?.hostname === "bundle";
    if (isOwnDocument) return;
    event.preventDefault();
    if (parsed && (parsed.protocol === "http:" || parsed.protocol === "https:")) {
      shell.openExternal(url).catch(() => undefined);
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    let parsed: URL | null = null;
    try {
      parsed = new URL(url);
    } catch {
      parsed = null;
    }
    if (parsed && (parsed.protocol === "http:" || parsed.protocol === "https:")) {
      shell.openExternal(url).catch(() => undefined);
    }
    return { action: "deny" };
  });

  trackWindowState(win, savedState);

  if (existsSync(rendererIndex)) {
    perfTraceMark("window-fire-load", { mode: RENDERER_SCHEME });
    void win.loadURL(rendererUrl);
  } else {
    const message = `Renderer build not found: ${rendererIndex}`;
    console.error(`[app-pi] ${message}`);
    showFailurePage(`${APP_BRAND_NAME} build missing`, message);
  }

  return win;
}

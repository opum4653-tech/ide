/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { app, BrowserWindow, shell } from "electron";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { APP_BRAND_NAME } from "@ninide/platform/app-version";
import { writeTerminalDiagnostic } from "./runtime/stallWatchdog";
import { getDiagnosticsLogPath, recordDiagnostic } from "./diagnostics/flightRecorder";
import { writeIncidentReport } from "./diagnostics/incidentWriter";
import { installDragRegion } from "./window";
import { createZoomController, setScaledTitleBarOverlay } from "./zoom";

export interface CreateMainWindowOptions {
  preloadPath: string;
  rendererIndex: string;
  perfTraceMark: (label: string, payload?: Record<string, unknown>) => void;
  notifyBridgeUnavailable: (reason: string) => void;
}

export function createMainWindow(opts: CreateMainWindowOptions): BrowserWindow {
  const { preloadPath, rendererIndex, perfTraceMark, notifyBridgeUnavailable } = opts;
  const appIconPath = app.isPackaged
    ? join(process.resourcesPath, "app-icon.png")
    : join(app.getAppPath(), "build", "icon.png");

  perfTraceMark("window-create", { phase: "before-construct" });
  const isMac = process.platform === "darwin";
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 680,
    minHeight: 440,
    title: APP_BRAND_NAME,
    icon: appIconPath,
    backgroundColor: "#0f172a",
    ...(isMac
      ? {
          titleBarStyle: "hidden" as const,
          titleBarOverlay: { color: "#00000000", symbolColor: "#ffffff", height: 32 },
        }
      : {
          frame: false,
          autoHideMenuBar: true,
        }),
    show: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
    },
  });

  const zoomController = createZoomController(win.webContents, () => {
    setScaledTitleBarOverlay(win);
  });

  win.webContents.on("will-attach-webview", (_event, webPreferences) => {
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
  });

  win.webContents.on("did-attach-webview", (_event, webviewContents) => {
    webviewContents.setWindowOpenHandler(({ url }) => {
      if (url && /^https?:\/\//i.test(url)) {
        void webviewContents.loadURL(url);
      }
      return { action: "deny" };
    });
  });

  let shown = false;
  let loadFailureShown = false;
  const showFailurePage = (title: string, message: string) => {
    if (loadFailureShown || win.isDestroyed()) return;
    loadFailureShown = true;
    const escapedMessage = message.replace(
      /[&<>]/g,
      (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[character] ?? character,
    );
    const diagLogPath = getDiagnosticsLogPath() ?? app.getPath("logs");
    const escapedLogPath = String(diagLogPath).replace(
      /[&<>]/g,
      (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[character] ?? character,
    );
    const failurePage = `<!doctype html><meta charset="utf-8"><title>${title}</title><style>body{margin:0;padding:32px;background:#f7f7f8;color:#202124;font:14px/1.6 -apple-system,BlinkMacSystemFont,sans-serif}main{max-width:820px;margin:8vh auto;padding:28px;border:1px solid #d9dce1;border-radius:12px;background:#fff}h1{font-size:20px;margin:0 0 12px}pre{white-space:pre-wrap;word-break:break-word;color:#5f6368}code{font-family:monospace}</style><main><h1>${title}</h1><pre>${escapedMessage}</pre><p>Diagnostic log saved at: <code>${escapedLogPath}</code></p><p>Open View -> Toggle Developer Tools or press the shortcut to inspect renderer errors, then reload.</p></main>`;
    void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(failurePage)}`);
    showWindow();
  };
  const showWindow = () => {
    if (shown || win.isDestroyed()) return;
    shown = true;
    win.show();
  };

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
    console.error(`[ninide-pi] renderer failed to load (${errorCode}): ${errorDescription} ${validatedURL}`);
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
  win.webContents.on("console-message", (_event, level, message, line, sourceId) => {
    if (level < 2) return;
    const now = Date.now();
    if (now - consoleBurstWindowStart > 10_000) {
      consoleBurstWindowStart = now;
      consoleBurstCount = 0;
    }
    consoleBurstCount += 1;
    console.warn(`[ninide-pi] renderer console level=${level} ${sourceId}:${line} ${message}`);
    if (consoleBurstCount <= 25 && !message.includes("diagnostics:record")) {
      recordDiagnostic({
        level: level >= 3 ? "error" : "warn",
        category: "renderer",
        message: `console[${level}] ${sourceId}:${line} ${message}`,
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
    console.error(`[ninide-pi] preload failed: ${preload}`, error);
    writeIncidentReport({
      kind: "preload.error",
      summary: `Preload failed (${preload}): ${String(error)}`,
      category: "crash",
      stack: error instanceof Error ? error.stack : undefined,
      meta: { preload },
    });
    showFailurePage(`${APP_BRAND_NAME} bridge failed to load`, `Electron preload bridge unavailable\n\n${preload}\n${String(error)}`);
    notifyBridgeUnavailable("preload-error");
  });
  let unresponsiveStartedAt: number | null = null;
  win.on("unresponsive", () => {
    unresponsiveStartedAt = Date.now();
    writeTerminalDiagnostic("ninide-freeze", "BrowserWindow became UNRESPONSIVE (UI thread blocked)");
    writeIncidentReport({
      kind: "window.unresponsive",
      summary: "BrowserWindow became UNRESPONSIVE (Electron/Renderer UI thread blocked > 5s)",
      category: "freeze",
    });
  });
  win.on("responsive", () => {
    const blockedMs = unresponsiveStartedAt ? Date.now() - unresponsiveStartedAt : undefined;
    unresponsiveStartedAt = null;
    writeTerminalDiagnostic("ninide-freeze", `BrowserWindow became responsive again${blockedMs ? ` after ${blockedMs}ms` : ""}`);
    recordDiagnostic({
      level: "warn",
      category: "freeze",
      message: "BrowserWindow became responsive again",
      ...(blockedMs !== undefined ? { durationMs: blockedMs } : {}),
      immediate: true,
    });
  });
  win.webContents.on("render-process-gone", (_event, details) => {
    writeTerminalDiagnostic("ninide-crash", "Renderer process gone", {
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
    console.error("[ninide-pi] renderer process gone:", details);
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
    const isOwnDocument = parsed?.protocol === "file:";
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

  installDragRegion(win);

  if (existsSync(rendererIndex)) {
    perfTraceMark("window-fire-load", { mode: "file" });
    void win.loadFile(rendererIndex);
  } else {
    const message = `Renderer build not found: ${rendererIndex}`;
    console.error(`[ninide-pi] ${message}`);
    showFailurePage(`${APP_BRAND_NAME} build missing`, message);
  }

  return win;
}

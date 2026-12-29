/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { app, BrowserWindow, session } from "electron";
import type { BridgeStatusPayload } from "../collaboration/sendSafe";
import { perfTraceMark } from "../diagnostics/perfTrace";
import { startEventLoopWatchdog, stopEventLoopWatchdog, writeTerminalDiagnostic } from "../diagnostics/stallWatchdog";
import { flushFlightRecorderSync } from "../diagnostics/flightRecorder";
import { writeIncidentReport } from "../diagnostics/incidentWriter";
import { installProcessGuards } from "./processGuards";
import { disposeAllLspServers } from "../../../platform/workspace/lsp/node/serverManager";
import { terminateComputeWorker } from "../../../platform/files/node/computeWorkerHost";
import { disposeComputerUseHostEngine } from "../window/computerUse";

import { ensureDataLayoutSync } from "@app/storage";

export interface AppLifecycleDeps {

  createMainWindow: () => BrowserWindow | null;
   
  installAppMenu: () => void;
   
  registerIpc: () => Promise<void> | void;

  onSecondInstance: (commandLine: ReadonlyArray<string>) => void;
   
  bridgeBroadcaster?: {
    start: (probe: () => BridgeStatusPayload) => void;
    stop: () => void;
  };
   
  onWindowCreated?: () => void;

  isBackgroundDraining?: () => boolean;
   
  bootBackgroundServices: () => Promise<void> | void;

  headless?: boolean;

  onBeforeQuit?: () => void;
}

export function installAppLifecycle(deps: AppLifecycleDeps): void {

  installProcessGuards();
  startEventLoopWatchdog();

  app.on("child-process-gone", (_event, details) => {
    // Windows STATUS_CONTROL_C_EXIT (0xC000013A / -1073741510) when user closes console / hits Ctrl+C.
    if (details.reason === "killed" && details.exitCode === -1073741510) return;
    writeTerminalDiagnostic("app-child-gone", `Child process exited (${details.type})`, {
      reason: details.reason,
      exitCode: details.exitCode,
      name: details.name,
      serviceName: details.serviceName,
    });
    writeIncidentReport({
      kind: "child.gone",
      summary: `Child process exited (${details.type}): reason=${details.reason} exitCode=${details.exitCode}`,
      category: "crash",
      meta: {
        type: details.type,
        reason: details.reason,
        exitCode: details.exitCode,
        name: details.name,
        serviceName: details.serviceName,
      },
    });
  });

  const {
    createMainWindow,
    installAppMenu,
    registerIpc,
    onSecondInstance,
    bridgeBroadcaster,
    onWindowCreated,
    bootBackgroundServices,
    onBeforeQuit,
  } = deps;

  app.on("second-instance", (_event, commandLine) => {
    const all = BrowserWindow.getAllWindows();
    if (all.length > 0) {
      const win = all[0];
      if (win.isMinimized()) win.restore();
      win.focus();
    }
    onSecondInstance(commandLine);
  });

  const isTrustedRendererOrigin = (origin: string | undefined): boolean => {
    if (!origin) return false;
    try {
      const parsed = new URL(origin);
      return parsed.protocol === "app-file:" && parsed.hostname === "bundle";
    } catch {
      return false;
    }
  };

  app.whenReady().then(async () => {
    perfTraceMark("app-whenReady");
    ensureDataLayoutSync();

    session.defaultSession.setPermissionCheckHandler((wc, permission, requestingOrigin) => {
      if (permission !== "media" && permission !== "clipboard-sanitized-write" && permission !== "clipboard-read") {
        return false;
      }
      const origin = requestingOrigin || wc?.getURL?.() || "";
      return isTrustedRendererOrigin(origin);
    });
    session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
      if (permission !== "media" && permission !== "clipboard-sanitized-write" && permission !== "clipboard-read") {
        callback(false);
        return;
      }
      const origin = details?.requestingUrl || wc?.getURL?.() || "";
      callback(isTrustedRendererOrigin(origin));
    });

    if (bridgeBroadcaster) {
      bridgeBroadcaster.start(() => ({
        available: true,
        consecutiveFailures: 0,
        lastErrorMessage: null,
        lastUpdated: Date.now(),
      }));
      app.on("before-quit", () => bridgeBroadcaster.stop());
    }

    installAppMenu();
    perfTraceMark("connectors-register-start");
    await registerIpc();
    perfTraceMark("connectors-register-end");

    if (!deps.headless) {
      createMainWindow();
      onWindowCreated?.();
    }

    void bootBackgroundServices();

    app.on("activate", () => {
      if (!deps.headless && BrowserWindow.getAllWindows().length === 0) createMainWindow();
    });
  }).catch((error) => {
    console.error("[appLifecycle] app.whenReady failed:", error);
  });

  app.on("window-all-closed", () => {
    if (deps.headless) {
      return;
    }
    if (process.platform !== "darwin" && !(deps.isBackgroundDraining?.() ?? false)) {
      app.quit();
    }
  });

  app.on("before-quit", () => {
    stopEventLoopWatchdog();
    disposeAllLspServers();
    disposeComputerUseHostEngine();
    void terminateComputeWorker().catch(() => undefined);
    flushFlightRecorderSync();
    onBeforeQuit?.();
  });
}

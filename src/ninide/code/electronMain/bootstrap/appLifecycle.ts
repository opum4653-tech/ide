/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { app, BrowserWindow } from "electron";
import type { BridgeStatusPayload } from "../collaboration/sendSafe";
import { hostCoreHealth } from "../runtime/hostHealth";
import { perfTraceMark } from "../observability/perfTrace";
import { startEventLoopWatchdog, stopEventLoopWatchdog, writeTerminalDiagnostic } from "../runtime/stallWatchdog";
import { installProcessGuards } from "./processGuards";
import { quitGateState } from "../host/hostModules/bootstrap/installHostModules";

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
   
  bootBackgroundServices: () => Promise<void> | void;
   
  onBeforeQuit?: () => void;
}

export function installAppLifecycle(deps: AppLifecycleDeps): void {

  installProcessGuards();
  startEventLoopWatchdog();

  app.on("child-process-gone", (_event, details) => {
    writeTerminalDiagnostic("ninide-child-gone", `Child process exited (${details.type})`, {
      reason: details.reason,
      exitCode: details.exitCode,
      name: details.name,
      serviceName: details.serviceName,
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

  const gotSingleInstanceLock = app.requestSingleInstanceLock();
  if (!gotSingleInstanceLock) {
    app.quit();
    return;
  }

  app.on("second-instance", (_event, commandLine) => {
    onSecondInstance(commandLine);
  });

  app.whenReady().then(async () => {
    perfTraceMark("app-whenReady");

    if (bridgeBroadcaster) {
      bridgeBroadcaster.start(() => ({
        available: true,
        consecutiveFailures: 0,
        lastErrorMessage: null,
        lastUpdated: Date.now(),
         
        hostCore: hostCoreHealth(),
      }));
      app.on("before-quit", () => bridgeBroadcaster.stop());
    }

    installAppMenu();
    perfTraceMark("connectors-register-start");
    await registerIpc();
    perfTraceMark("connectors-register-end");

    createMainWindow();
    onWindowCreated?.();

    void bootBackgroundServices();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    });
  });

  app.on("window-all-closed", () => {

    if (process.platform !== "darwin" && !quitGateState.backgroundDraining) {
      app.quit();
    }
  });

  app.on("before-quit", () => {
    stopEventLoopWatchdog();
    onBeforeQuit?.();
  });
}

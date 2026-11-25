 















import { app, BrowserWindow } from "electron";
import type { BridgeStatusPayload } from "../collaboration/send-safe";
import { hostCoreHealth } from "../runtime/host-health";
import { perfTraceMark } from "../observability/perf-trace";
import { installProcessGuards } from "./process-guards";
import { quitGateState } from "../agent/host-modules/bootstrap/install-host-modules";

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
    onBeforeQuit?.();
  });
}

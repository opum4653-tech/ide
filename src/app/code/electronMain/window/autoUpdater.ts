/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { app, BrowserWindow, ipcMain } from "electron";
import { autoUpdater, type ProgressInfo, type UpdateInfo } from "electron-updater";
import { createMainLogger, type MainLogger } from "@app/logging-main";

export interface AutoUpdaterOptions {
   
  autoDownload?: boolean;
   
  autoInstallOnAppQuit?: boolean;

  channelPrefix?: string;
}

export interface AutoUpdaterHandle {

  trigger: () => Promise<void>;
   
  stop: () => void;
}

export function installAutoUpdater(opts: AutoUpdaterOptions = {}): AutoUpdaterHandle {
  const log: MainLogger = createMainLogger({ name: "auto-updater" });
  autoUpdater.autoDownload = opts.autoDownload ?? false;
  autoUpdater.autoInstallOnAppQuit = opts.autoInstallOnAppQuit ?? true;

  const prefix = opts.channelPrefix ?? "app:auto-update";

  const onError = (err: Error, message?: string) => {
    log.error({ err: err?.message, stack: err?.stack, message }, "auto-updater error");
  };
  const onChecking = () => log.info("checking-for-update");
  const onAvailable = (info: UpdateInfo) => log.info({ version: info.version }, "update-available");
  const onNotAvailable = (info: UpdateInfo) => log.info({ version: info.version }, "update-not-available");
  const onProgress = (p: ProgressInfo) =>
    log.info(
      { percent: p.percent, transferred: p.transferred, total: p.total, bytesPerSecond: p.bytesPerSecond },
      "download-progress",
    );
  const onDownloaded = (info: UpdateInfo) =>
    log.info({ version: info.version }, "update-downloaded (will install on next quit)");

  autoUpdater.on("error", onError);
  autoUpdater.on("checking-for-update", onChecking);
  autoUpdater.on("update-available", onAvailable);
  autoUpdater.on("update-not-available", onNotAvailable);
  autoUpdater.on("download-progress", onProgress);
  autoUpdater.on("update-downloaded", onDownloaded);

  const broadcast = (channel: string, payload: unknown) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send(channel, payload);
      }
    }
  };

  type UpdateState = {
    status: "idle" | "checking" | "available" | "not-available" | "downloading" | "downloaded" | "error";
    version?: string;
    percent?: number;
    error?: string;
  };
  let state: UpdateState = { status: "idle" };
  const setState = (patch: UpdateState) => {
    state = { ...state, ...patch };
    broadcast(`${prefix}-state`, state);
  };

  const onCheckingIpc = () => setState({ status: "checking" });
  const onAvailableIpc = (info: UpdateInfo) => {
    setState({ status: "available", version: info.version });
    broadcast(`${prefix}-available`, { version: info.version });
  };
  const onNotAvailableIpc = (info: UpdateInfo) => setState({ status: "not-available", version: info.version });
  const onProgressIpc = (p: ProgressInfo) => {
    setState({ status: "downloading", percent: p.percent });
    broadcast(`${prefix}-progress`, { percent: p.percent });
  };
  const onDownloadedIpc = (info: UpdateInfo) => {
    setState({ status: "downloaded", version: info.version });
    broadcast(`${prefix}-downloaded`, { version: info.version });
  };
  const onErrorIpc = (err: Error) => setState({ status: "error", error: err?.message });

  autoUpdater.on("checking-for-update", onCheckingIpc);
  autoUpdater.on("update-available", onAvailableIpc);
  autoUpdater.on("update-not-available", onNotAvailableIpc);
  autoUpdater.on("download-progress", onProgressIpc);
  autoUpdater.on("update-downloaded", onDownloadedIpc);
  autoUpdater.on("error", onErrorIpc);

  const updaterChannels = [
    "app:auto-update-state",
    "app:check-updates",
    "app:install-updates",
  ] as const;
  for (const ch of updaterChannels) {
    try { ipcMain.removeHandler(ch); } catch { /* ignore if unregistered */ }
  }

  ipcMain.handle("app:auto-update-state", () => state);
  ipcMain.handle("app:check-updates", async () => {
    await triggerCheck();
    return state;
  });
  ipcMain.handle("app:install-updates", () => {
    if (state.status !== "downloaded") return { ok: false, error: "no downloaded update" };
    autoUpdater.quitAndInstall(false, true);
    return { ok: true };
  });

  let started = false;
  let checkPromise: Promise<void> | null = null;
  const triggerCheck = async (): Promise<void> => {
    if (!app.isPackaged) {
      return;
    }

    if (checkPromise) return checkPromise;
    checkPromise = (async () => {
      try {
        started = true;
        await autoUpdater.checkForUpdates();
      } catch (err) {
        log.error({ err: err instanceof Error ? err.message : String(err) }, "checkForUpdates threw");
      } finally {
        started = false;
        checkPromise = null;
      }
    })();
    return checkPromise;
  };
  return {
    trigger: triggerCheck,
    stop: () => {
      autoUpdater.off("error", onError);
      autoUpdater.off("checking-for-update", onChecking);
      autoUpdater.off("update-available", onAvailable);
      autoUpdater.off("update-not-available", onNotAvailable);
      autoUpdater.off("download-progress", onProgress);
      autoUpdater.off("update-downloaded", onDownloaded);
      autoUpdater.off("checking-for-update", onCheckingIpc);
      autoUpdater.off("update-available", onAvailableIpc);
      autoUpdater.off("update-not-available", onNotAvailableIpc);
      autoUpdater.off("download-progress", onProgressIpc);
      autoUpdater.off("update-downloaded", onDownloadedIpc);
      autoUpdater.off("error", onErrorIpc);
      for (const ch of updaterChannels) {
        try { ipcMain.removeHandler(ch); } catch { /* ignore if already removed */ }
      }
    },
  };
}

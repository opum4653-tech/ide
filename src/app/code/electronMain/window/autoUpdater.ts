/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { app, BrowserWindow, ipcMain, shell } from "electron";
import { createMainLogger, type MainLogger } from "@app/logging-main";

export interface AutoUpdaterOptions {
  autoDownload?: boolean;
  autoInstallOnAppQuit?: boolean;
  channelPrefix?: string;
  /** Optional JSON manifest URL returning { version: string; downloadUrl?: string } (VS Code-style). */
  manifestUrl?: string;
}

export interface AutoUpdaterHandle {
  trigger: () => Promise<void>;
  stop: () => void;
}

interface UpdateManifest {
  version: string;
  downloadUrl?: string;
}

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, "").split(".").map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, "").split(".").map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  }
  return 0;
}

export function installAutoUpdater(opts: AutoUpdaterOptions = {}): AutoUpdaterHandle {
  const log: MainLogger = createMainLogger({ name: "auto-updater" });
  const prefix = opts.channelPrefix ?? "app:auto-update";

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
    downloadUrl?: string;
  };
  let state: UpdateState = { status: "idle" };
  const setState = (patch: UpdateState) => {
    state = { ...state, ...patch };
    broadcast(`${prefix}-state`, state);
  };

  const updaterChannels = [
    "app:auto-update-state",
    "app:check-updates",
    "app:install-updates",
  ] as const;
  for (const ch of updaterChannels) {
    try { ipcMain.removeHandler(ch); } catch { /* ignore if unregistered */ }
  }

  let checkPromise: Promise<void> | null = null;
  const triggerCheck = async (): Promise<void> => {
    if (!app.isPackaged) {
      return;
    }
    const manifestUrl = opts.manifestUrl ?? process.env.APP_UPDATE_MANIFEST_URL;
    if (!manifestUrl) {
      setState({ status: "not-available", version: app.getVersion() });
      return;
    }
    if (checkPromise) return checkPromise;
    checkPromise = (async () => {
      setState({ status: "checking" });
      try {
        const res = await fetch(manifestUrl, { headers: { Accept: "application/json" } });
        if (!res.ok) {
          throw new Error(`Update manifest returned HTTP ${res.status}`);
        }
        const manifest = (await res.json()) as UpdateManifest;
        const current = app.getVersion();
        if (manifest.version && compareSemver(manifest.version, current) > 0) {
          log.info({ current, latest: manifest.version }, "update-available");
          setState({ status: "available", version: manifest.version, downloadUrl: manifest.downloadUrl });
          broadcast(`${prefix}-available`, { version: manifest.version, downloadUrl: manifest.downloadUrl });
        } else {
          log.info({ version: current }, "update-not-available");
          setState({ status: "not-available", version: current });
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        log.error({ err: message }, "update manifest check failed");
        setState({ status: "error", error: message });
      } finally {
        checkPromise = null;
      }
    })();
    return checkPromise;
  };

  ipcMain.handle("app:auto-update-state", () => state);
  ipcMain.handle("app:check-updates", async () => {
    await triggerCheck();
    return state;
  });
  ipcMain.handle("app:install-updates", async () => {
    if (state.status === "available" && state.downloadUrl) {
      await shell.openExternal(state.downloadUrl);
      return { ok: true };
    }
    return { ok: false, error: "no update download URL available" };
  });

  return {
    trigger: triggerCheck,
    stop: () => {
      for (const ch of updaterChannels) {
        try { ipcMain.removeHandler(ch); } catch { /* ignore if already removed */ }
      }
    },
  };
}

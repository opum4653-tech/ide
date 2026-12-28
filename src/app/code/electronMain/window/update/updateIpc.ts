/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { BrowserWindow, ipcMain } from "electron";
import {
  isUpdateMode,
  StateType,
  toUpdateSnapshot,
  type IAutoUpdateConfiguration,
  type IUpdateActionResult,
  type IUpdateProgress,
  type IUpdateService,
  type IUpdateSnapshot,
} from "../../../../platform/environment/common/update";
import { enumValue, recordValue, requiredBoolean } from "../../ipc/validation";

export const UPDATE_IPC_INVOKE_CHANNELS = [
  "app:auto-update-state",
  "app:check-updates",
  "app:download-update",
  "app:install-updates",
  "app:update-config-get",
  "app:update-config-set",
] as const;

export const UPDATE_IPC_EVENT_CHANNELS = [
  "app:auto-update-state",
  "app:auto-update-available",
  "app:auto-update-progress",
  "app:auto-update-downloaded",
  "app:update-config-changed",
] as const;

export interface UpdateIpcHandle {
  getSnapshot(): IUpdateSnapshot;
  dispose(): void;
}

export function registerUpdateIpc(opts: {
  service: IUpdateService;
  currentVersion: string;
  channelPrefix?: string;
}): UpdateIpcHandle {
  const { service, currentVersion } = opts;
  const prefix = opts.channelPrefix ?? "app:auto-update";

  for (const ch of UPDATE_IPC_INVOKE_CHANNELS) {
    try {
      ipcMain.removeHandler(ch);
    } catch {
      // Ignore if channel had no previous handler.
    }
  }

  let latestProgress: IUpdateProgress | undefined;
  let checkedUpToDate = false;
  let lastExplicit = false;

  const broadcast = (channel: string, payload: unknown) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send(channel, payload);
      }
    }
  };

  const buildSnapshot = (): IUpdateSnapshot =>
    toUpdateSnapshot({
      state: service.state,
      config: service.getConfiguration(),
      currentVersion,
      progress: latestProgress,
      checkedUpToDate,
      explicit: lastExplicit,
    });

  const emitConfig = (config: IAutoUpdateConfiguration) => {
    broadcast("app:update-config-changed", config);
  };

  const unsubState = service.onDidChangeState((nextState) => {
    if (nextState.type === StateType.CheckingForUpdates) {
      checkedUpToDate = false;
      latestProgress = undefined;
      lastExplicit = nextState.explicit;
    } else if (nextState.type === StateType.Idle && !nextState.error) {
      checkedUpToDate = true;
    } else if (nextState.type !== StateType.Downloading && nextState.type !== StateType.Overwriting) {
      latestProgress = undefined;
    }

    const snapshot = buildSnapshot();
    broadcast(`${prefix}-state`, snapshot);

    if (nextState.type === StateType.AvailableForDownload) {
      broadcast(`${prefix}-available`, {
        version: nextState.update.productVersion ?? nextState.update.version,
        downloadUrl: nextState.update.url,
        notes: nextState.update.notes,
        timestamp: nextState.update.timestamp,
      });
    } else if (nextState.type === StateType.Downloaded) {
      broadcast(`${prefix}-downloaded`, {
        version: nextState.update.productVersion ?? nextState.update.version,
        notes: nextState.update.notes,
      });
    }
  });

  const unsubProgress = service.onDidDownloadProgress?.((progress) => {
    latestProgress = progress;
    broadcast(`${prefix}-progress`, progress);
    broadcast(`${prefix}-state`, buildSnapshot());
  });

  ipcMain.handle("app:auto-update-state", () => buildSnapshot());

  ipcMain.handle("app:check-updates", async () => {
    lastExplicit = true;
    await service.checkForUpdates(true);
    return buildSnapshot();
  });

  ipcMain.handle("app:download-update", async (): Promise<IUpdateActionResult> => {
    await service.downloadUpdate(true);
    const snap = buildSnapshot();
    if (snap.status === "error") {
      return { ok: false, error: snap.error, snapshot: snap };
    }
    return { ok: true, snapshot: snap };
  });

  ipcMain.handle("app:install-updates", async (): Promise<IUpdateActionResult> => {
    const st = service.state;
    if (st.type === StateType.AvailableForDownload) {
      await service.downloadUpdate(true);
      const afterDownload = buildSnapshot();
      if (afterDownload.status === "error") {
        return { ok: false, error: afterDownload.error, snapshot: afterDownload };
      }
      if (service.state.type === StateType.Downloaded) {
        await service.quitAndInstall();
      }
      return { ok: true, snapshot: buildSnapshot() };
    }
    if (st.type === StateType.Downloaded || st.type === StateType.Ready) {
      await service.quitAndInstall();
      return { ok: true, snapshot: buildSnapshot() };
    }
    return {
      ok: false,
      error: "No downloaded or installable update is ready",
      snapshot: buildSnapshot(),
    };
  });

  ipcMain.handle("app:update-config-get", () => service.getConfiguration());

  ipcMain.handle("app:update-config-set", async (_event, args: unknown) => {
    const input = recordValue(args ?? {}, "app:update-config-set payload");
    let config = service.getConfiguration();
    if (input.mode !== undefined) {
      const mode = enumValue(input.mode, "mode", ["default", "start", "manual", "none"] as const);
      if (!isUpdateMode(mode)) {
        throw new Error(`Invalid update mode: ${String(input.mode)}`);
      }
      config = await service.setUpdateMode(mode);
    }
    if (input.enableAutoDownload !== undefined) {
      const enabled = requiredBoolean(input.enableAutoDownload, "enableAutoDownload");
      config = await service.setAutoDownload(enabled);
    }
    const snapshot = buildSnapshot();
    emitConfig(config);
    broadcast(`${prefix}-state`, snapshot);
    return { ok: true, config, snapshot };
  });

  return {
    getSnapshot: buildSnapshot,
    dispose: () => {
      unsubState();
      unsubProgress?.();
      for (const ch of UPDATE_IPC_INVOKE_CHANNELS) {
        try {
          ipcMain.removeHandler(ch);
        } catch {
          // Ignore already removed handler.
        }
      }
    },
  };
}

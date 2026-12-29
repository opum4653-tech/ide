/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain, type BrowserWindow } from "electron";
import type { IServerChannel } from "../../../base/parts/ipc/common/ipc";
import { assertMainFrameSender } from "./senderValidation";

const channels = new Map<string, IServerChannel<void>>();
let installed = false;
let windowGetter: (() => BrowserWindow | null) | null = null;

export function bindChannelRouterWindow(getWindow: () => BrowserWindow | null): void {
  windowGetter = getWindow;
}

export function registerIpcChannel(
  name: string,
  channel: IServerChannel<void>,
): void {
  channels.set(name, channel);
  if (!installed) {
    installed = true;
    ipcMain.removeHandler("app:channel");
    ipcMain.handle(
      "app:channel",
      async (
        event,
        payload: { channel?: unknown; command?: unknown; arg?: unknown },
      ) => {
        if (!windowGetter) {
          throw new Error("IPC channel router sender guard not bound");
        }
        assertMainFrameSender(event, windowGetter, "app:channel");
        const channelName = typeof payload?.channel === "string" ? payload.channel : "";
        const command = typeof payload?.command === "string" ? payload.command : "";
        const target = channels.get(channelName);
        if (!target) {
          throw new Error(`Unknown IPC channel: ${channelName}`);
        }
        return target.call(undefined, command, payload?.arg);
      },
    );
  }
}

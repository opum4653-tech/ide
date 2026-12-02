/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain } from "electron";
import type { IServerChannel } from "../../../src/ninide/base/parts/ipc/common/ipc";

const channels = new Map<string, IServerChannel<void>>();
let installed = false;

export function registerIpcChannel(
  name: string,
  channel: IServerChannel<void>,
): void {
  channels.set(name, channel);
  if (!installed) {
    installed = true;
    ipcMain.removeHandler("ninide:channel");
    ipcMain.handle(
      "ninide:channel",
      async (
        _event,
        payload: { channel?: unknown; command?: unknown; arg?: unknown },
      ) => {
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

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain, type IpcMainInvokeEvent } from "electron";
import { createMainLogger } from "@ninide/logging-main";

const log = createMainLogger({ name: "ipc-wrap" });

export type WrappedHandler<TArgs, TResult> = (
  event: IpcMainInvokeEvent,
  args: TArgs,
) => Promise<TResult> | TResult;

export function wrapIpcHandler<TArgs = unknown, TResult = unknown>(
  channel: string,
  fn: WrappedHandler<TArgs, TResult>,
): void {
  ipcMain.handle(channel, async (event, args) => {
    try {
      return await fn(event, args as TArgs);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log.error(`ipc:${channel} handler failed: ${message}`);
      throw error;
    }
  });
}

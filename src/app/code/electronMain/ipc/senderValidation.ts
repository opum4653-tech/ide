/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { BrowserWindow, IpcMainInvokeEvent } from "electron";

export function assertMainFrameSender(
  event: IpcMainInvokeEvent,
  getWindow: () => BrowserWindow | null,
  channel: string,
): void {
  const win = getWindow();
  if (!win || win.isDestroyed()) {
    throw new Error(`Unauthorized IPC caller for ${channel}: main window unavailable`);
  }
  if (!event.senderFrame || event.senderFrame !== win.webContents.mainFrame) {
    throw new Error(`Unauthorized IPC caller for ${channel}: main frame required`);
  }
  if (event.sender && event.sender !== win.webContents) {
    throw new Error(`Unauthorized IPC caller for ${channel}: webContents mismatch`);
  }
}

export function assertPlainRecordOrUndefined(
  value: unknown,
  label: string,
): Record<string, unknown> {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Invalid ${label}: expected plain object`);
  }
  return value as Record<string, unknown>;
}

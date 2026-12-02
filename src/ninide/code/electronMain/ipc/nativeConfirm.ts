/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { dialog, type BrowserWindow } from "electron";

export async function confirmDangerousAction(options: {
  window: BrowserWindow | null | undefined;
  title: string;
  message: string;
  detail?: string;
   
  confirmLabel?: string;
}): Promise<void> {
  const boxOptions = {
    type: "warning" as const,
    buttons: [options.confirmLabel ?? "Allow", "Deny"],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
    title: options.title,
    message: options.message,
    detail: options.detail,
  };
  const { response } = options.window && !options.window.isDestroyed()
    ? await dialog.showMessageBox(options.window, boxOptions)
    : await dialog.showMessageBox(boxOptions);
  if (response !== 0) {
    throw new Error(`${options.title}: User declined the operation`);
  }
}

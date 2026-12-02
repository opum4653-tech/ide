/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { app, ipcMain } from "electron";

import { describeDataDir, resetDataDir, setDataDir } from "../dataDir";

export function registerDataDirIpc(): void {
  ipcMain.handle("host:data-dir", () => describeDataDir());

  ipcMain.handle("host:data-dir-set", (_event, args?: { path?: unknown }) => {
    const path = typeof args?.path === "string" ? args.path : "";
    if (!path.trim()) return { ok: false as const, error: "Missing directory path" };
    try {
      return setDataDir(path);
    } catch (cause) {
      return { ok: false as const, error: cause instanceof Error ? cause.message : String(cause) };
    }
  });

  ipcMain.handle("host:data-dir-reset", () => resetDataDir());

  ipcMain.handle("host:relaunch", () => {
     
    setTimeout(() => {
      app.relaunch();
      app.exit(0);
    }, 150);
    return { ok: true as const };
  });
}

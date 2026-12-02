/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { app, BrowserWindow, Menu, shell } from "electron";
import { join } from "node:path";
import { APP_BRAND_NAME } from "@ninide/platform/app-version";
import { createZoomController } from "./zoom";

export interface InstallAppMenuOptions {

  getMainWindow: () => BrowserWindow | null;
}

export function installAppMenu(opts: InstallAppMenuOptions): void {
  const { getMainWindow } = opts;

  const reloadRenderer = (ignoreCache = false) => {
    const win = getMainWindow();
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) {
      console.warn("[ninide-pi] reloadRenderer ignored - no main window");
      return false;
    }
    if (ignoreCache) win.webContents.reloadIgnoringCache();
    else win.webContents.reload();
    return true;
  };

  const toggleDevTools = () => {
    const win = getMainWindow();
    const contents = win?.webContents;
    if (!contents) return;
    if (contents.isDevToolsOpened()) contents.closeDevTools();
    else contents.openDevTools({ mode: "detach", activate: true });
  };

  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { role: "editMenu" },
      {
        label: "View",
        submenu: [
          {
            id: "reload",
            label: "Reload",
            accelerator: process.platform === "darwin" ? "Command+R" : "Ctrl+R",
            click: () => reloadRenderer(false),
          },
          {
            id: "forceReload",
            label: "Force Reload",
            accelerator: process.platform === "darwin" ? "Command+Shift+R" : "Ctrl+Shift+R",
            click: () => reloadRenderer(true),
          },
          { type: "separator" },
          {
            id: "zoomIn",
            label: "Zoom In",
            accelerator: process.platform === "darwin" ? "Command++" : "Ctrl++",
            click: () => {
              const win = getMainWindow();
              if (win && !win.isDestroyed()) createZoomController(win.webContents).zoomIn();
            },
          },
          {
            id: "zoomOut",
            label: "Zoom Out",
            accelerator: process.platform === "darwin" ? "Command+-" : "Ctrl+-",
            click: () => {
              const win = getMainWindow();
              if (win && !win.isDestroyed()) createZoomController(win.webContents).zoomOut();
            },
          },
          {
            id: "resetZoom",
            label: "Reset Zoom",
            accelerator: process.platform === "darwin" ? "Command+0" : "Ctrl+0",
            click: () => {
              const win = getMainWindow();
              if (win && !win.isDestroyed()) createZoomController(win.webContents).reset();
            },
          },
          { type: "separator" },
          {
            id: "toggleDevTools",
            label: "Toggle Developer Tools",
            accelerator: process.platform === "darwin" ? "Alt+Command+I" : "Ctrl+Shift+I",
            click: toggleDevTools,
          },
          {
            id: "toggleDevToolsF12",
            label: "Toggle Developer Tools (F12)",
            accelerator: "F12",
            click: toggleDevTools,
          },
        ],
      },
      { role: "windowMenu" },
      {
        role: "help",
        submenu: [
          {
            label: "Privacy Policy",
            click: async () => {

              const policyPath = join(process.resourcesPath, "PRIVACY.md");
              const result = await shell.openPath(policyPath);
              if (result) {
                 
                console.warn(`[ninide-pi] failed to open PRIVACY.md at ${policyPath}: ${result}`);
              }
            },
          },

          {
            label: "Open Log Folder",
            click: async () => {
              const error = await shell.openPath(app.getPath("logs"));
              if (error) console.warn(`[ninide-pi] failed to open logs dir: ${error}`);
            },
          },
          {
            label: "Copy Diagnostics",
            click: async () => {
              const { clipboard } = await import("electron");
              const lines = [
                `${APP_BRAND_NAME} ${app.getVersion()}`,
                `Electron ${process.versions.electron} / Chrome ${process.versions.chrome} / Node ${process.versions.node}`,
                `Platform: ${process.platform} ${process.arch} / ${process.getSystemVersion()}`,
                `Packaged: ${app.isPackaged}`,
                `Logs: ${app.getPath("logs")}`,
                `UserData: ${app.getPath("userData")}`,
                `Generated: ${new Date().toISOString()}`,
              ];
              clipboard.writeText(lines.join("\n"));
            },
          },
        ],
      },
    ]),
  );
}

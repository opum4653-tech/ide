/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { app, BrowserWindow, Menu, shell, dialog } from "electron";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { APP_BRAND_NAME } from "@app/platform/appVersion";
import { createZoomController, getZoomController } from "./zoom";
import { buildDebugReportText, clearIncidentReports } from "../diagnostics/incidentWriter";
import { clearDiagnosticsLogFile, getFlightRecorderLogsDir } from "../diagnostics/flightRecorder";
import { resetFreshRuntimeState } from "../diagnostics/runtimeRecovery";
import { agentHome } from "@app/storage";

export interface InstallAppMenuOptions {

  getMainWindow: () => BrowserWindow | null;
  onCheckForUpdates?: () => void;
}

export function installAppMenu(opts: InstallAppMenuOptions): void {
  const { getMainWindow } = opts;

  const reloadRenderer = (ignoreCache = false) => {
    const win = getMainWindow();
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) {
      console.warn("[app-pi] reloadRenderer ignored - no main window");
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
              if (win && !win.isDestroyed()) {
                (getZoomController(win.webContents) ?? createZoomController(win.webContents)).zoomIn();
              }
            },
          },
          {
            id: "zoomOut",
            label: "Zoom Out",
            accelerator: process.platform === "darwin" ? "Command+-" : "Ctrl+-",
            click: () => {
              const win = getMainWindow();
              if (win && !win.isDestroyed()) {
                (getZoomController(win.webContents) ?? createZoomController(win.webContents)).zoomOut();
              }
            },
          },
          {
            id: "resetZoom",
            label: "Reset Zoom",
            accelerator: process.platform === "darwin" ? "Command+0" : "Ctrl+0",
            click: () => {
              const win = getMainWindow();
              if (win && !win.isDestroyed()) {
                (getZoomController(win.webContents) ?? createZoomController(win.webContents)).reset();
              }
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
      {
        label: "Window",
        submenu: [
          { role: "minimize" },
          { role: "togglefullscreen" },
          ...(process.platform === "darwin"
            ? [{ type: "separator" as const }, { role: "front" as const }]
            : []),
        ],
      },
      {
        role: "help",
        submenu: [
          ...(opts.onCheckForUpdates
            ? [
                {
                  label: "Check for Updates...",
                  click: () => opts.onCheckForUpdates?.(),
                },
                { type: "separator" as const },
              ]
            : []),
          {
            label: "Privacy Policy",
            click: async () => {

              const policyPath = join(process.resourcesPath, "PRIVACY.md");
              const result = await shell.openPath(policyPath);
              if (result) {
                 
                console.warn(`[app-pi] failed to open PRIVACY.md at ${policyPath}: ${result}`);
              }
            },
          },

          {
            label: "Open Log Folder",
            click: async () => {
              const error = await shell.openPath(app.getPath("logs"));
              if (error) console.warn(`[app-pi] failed to open logs dir: ${error}`);
            },
          },
          {
            label: "Copy Diagnostics",
            click: async () => {
              const { clipboard } = await import("electron");
              clipboard.writeText(buildDebugReportText(120));
            },
          },
          {
            label: "Export Debug Report...",
            click: async () => {
              const win = getMainWindow();
              const stamp = new Date().toISOString().slice(0, 10);
              const saveOptions: Electron.SaveDialogOptions = {
                title: `Export ${APP_BRAND_NAME} Debug Report`,
                defaultPath: join(getFlightRecorderLogsDir() ?? app.getPath("logs"), `app-debug-${stamp}.log`),
                filters: [{ name: "Log Files", extensions: ["log", "txt"] }],
              };
              const res =
                win && !win.isDestroyed()
                  ? await dialog.showSaveDialog(win, saveOptions)
                  : await dialog.showSaveDialog(saveOptions);
              if (!res.canceled && res.filePath) {
                await writeFile(res.filePath, buildDebugReportText(500), "utf8");
              }
            },
          },
          { type: "separator" },
          {
            label: "Reset Local Cache & Logs (Fresh Mode)",
            click: async () => {
              const win = getMainWindow();
              const msgOptions: Electron.MessageBoxOptions = {
                type: "question",
                buttons: ["Reset Cache", "Cancel"],
                defaultId: 0,
                cancelId: 1,
                title: "Reset Runtime Cache",
                message: "Reset local event logs, SQLite WAL buffers, and old crash/freeze traces?",
                detail: "Your workspaces, chats, models, and settings are preserved.",
              };
              const confirm =
                win && !win.isDestroyed()
                  ? await dialog.showMessageBox(win, msgOptions)
                  : await dialog.showMessageBox(msgOptions);
              if (confirm.response === 0) {
                resetFreshRuntimeState(app.getPath("userData"), agentHome());
                clearDiagnosticsLogFile();
                clearIncidentReports();
              }
            },
          },
        ],
      },
    ]),
  );
}

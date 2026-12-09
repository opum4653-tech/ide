/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { app, Menu, nativeImage, Tray, type BrowserWindow } from "electron";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { product } from "@app/product";

export interface AppTrayHandle {
  destroy(): void;
}

function resolveTrayIconPath(mainDirname: string): string | null {
  const candidates =
    process.platform === "win32"
      ? [
          join(process.resourcesPath ?? "", "app-icon.png"),
          join(mainDirname, "../../build/icon.ico"),
          join(mainDirname, "../../build/icon.png"),
        ]
      : [
          join(process.resourcesPath ?? "", "app-icon.png"),
          join(mainDirname, "../../build/icon.png"),
        ];
  return candidates.find((p) => p && existsSync(p)) ?? null;
}

export function installAppTray(opts: {
  mainDirname: string;
  getMainWindow: () => BrowserWindow | null;
  onCheckForUpdates?: () => void;
}): AppTrayHandle | null {
  const iconPath = resolveTrayIconPath(opts.mainDirname);
  if (!iconPath) return null;

  const image = nativeImage.createFromPath(iconPath);
  if (image.isEmpty()) return null;

  const tray = new Tray(image.resize({ width: 16, height: 16 }));
  tray.setToolTip(product.nameShort);

  const showWindow = () => {
    const win = opts.getMainWindow();
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  };

  const contextMenu = Menu.buildFromTemplate([
    { label: `Open ${product.nameShort}`, click: showWindow },
    ...(opts.onCheckForUpdates
      ? [{ label: "Check for Updates", click: opts.onCheckForUpdates }]
      : []),
    { type: "separator" as const },
    { label: `Quit ${product.nameShort}`, click: () => app.quit() },
  ]);

  tray.setContextMenu(contextMenu);
  tray.on("click", showWindow);
  tray.on("double-click", showWindow);

  return {
    destroy() {
      tray.destroy();
    },
  };
}

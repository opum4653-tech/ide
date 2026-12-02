/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { BrowserWindow } from "electron";

const DRAG_REGION_CSS = `
:root {
  --ob-titlebar-height: 32px;
}
[data-ninide-drag] {
  -webkit-app-region: drag;
  app-region: drag;
  height: var(--ob-titlebar-height);
}
[data-ninide-nodrag],
[data-ninide-nodrag] * {
  -webkit-app-region: no-drag;
  app-region: no-drag;
}
`;

export function installDragRegion(win: BrowserWindow): void {
  win.webContents.on("did-finish-load", () => {
    win.webContents
      .executeJavaScript(
        `(() => {
          const id = "ninide-drag-region";
          if (document.getElementById(id)) return;
          const style = document.createElement("style");
          style.id = id;
          style.textContent = ${JSON.stringify(DRAG_REGION_CSS)};
          document.head.appendChild(style);
        })()`,
        true,
      )
      .catch((err) => {

        console.warn("[ninide-pi] drag region injection failed:", err);
      });
  });
}

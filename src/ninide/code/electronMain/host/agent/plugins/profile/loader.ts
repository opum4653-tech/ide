/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { app } from "electron";
import { HarnessPluginLoader } from "@ninide/plugin-host";

export class ElectronHarnessPluginLoader extends HarnessPluginLoader {
  override exit(): void {
    try {
      app.relaunch();
      app.exit(0);
    } catch (error) {
      console.error("[ninide] failed to relaunch electron app:", error);
    }
  }
}

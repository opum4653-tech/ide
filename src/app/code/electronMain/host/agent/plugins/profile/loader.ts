/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getMainPlatformHandlers, relaunchAppViaBridge } from "../../../../agentSlot/workerBridge";
import { HarnessPluginLoader } from "@app/plugin-host";

export class ElectronHarnessPluginLoader extends HarnessPluginLoader {
  override exit(): void {
    try {
      void relaunchAppViaBridge();
      getMainPlatformHandlers().exit?.(0);
    } catch (error) {
      console.error("[app] failed to relaunch electron app:", error);
    }
  }
}

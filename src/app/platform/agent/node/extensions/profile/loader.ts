/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { HarnessPluginLoader } from "@app/pluginHost";
import { getAgentHostDeps } from "../../../common/contracts/hostDeps";

export class ElectronHarnessPluginLoader extends HarnessPluginLoader {
  override exit(): void {
    try {
      void getAgentHostDeps().platform?.relaunchApp?.();
      getAgentHostDeps().platform?.exitApp?.(0);
    } catch (error) {
      console.error("[app] failed to relaunch electron app:", error);
    }
  }
}

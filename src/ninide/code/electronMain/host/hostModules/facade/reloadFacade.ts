/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentHostState } from "../stateShape";
import { reloadProfile as reloadProfileImpl } from "../surface/reloadProfile";
import {
  captureReloadableContextServices as captureReloadableContextServicesImpl,
  restoreCapturedContextServices as restoreCapturedContextServicesImpl,
} from "../contextServicesSnapshot";
import { scheduleProfileReload } from "../profileReloadTransaction";

export function buildReloadFacade(state: AgentHostState) {
  return {
    reloadProfile: async (): Promise<void> => reloadProfileImpl(state, scheduleProfileReload),
    captureReloadableContextServices: () => captureReloadableContextServicesImpl(),
    restoreCapturedContextServices: (captured: Map<string, unknown>) =>
      restoreCapturedContextServicesImpl(captured),
  };
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentHostState } from "../stateShape";

export function buildToolsFacade(_state: AgentHostState) {
  return {
    createToolRegistry: (_onChange?: () => void) => null,
    createPiRuntime: () => null,
    createPiSessionFacade: () => null,
    createPiToolExtension: () => null,
    createPiPlanModeFactory: () => null,
  };
}

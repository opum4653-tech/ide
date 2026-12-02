/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentHostState } from "../stateShape";

export function buildInitFacade(_state: AgentHostState) {
  return {
    init: async (_opts?: unknown) => undefined,
    waitUntilReady: async () => undefined,
    ensureTypertReady: async () => undefined,
  };
}

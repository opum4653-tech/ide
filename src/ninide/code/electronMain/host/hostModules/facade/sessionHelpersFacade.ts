/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentHostState } from "../stateShape";

export function buildSessionHelpersFacade(_state: AgentHostState) {
  return {
    isCurrentSessionPath: (sessionPath: string | undefined, cwd: string | undefined): boolean =>
      sessionPath !== undefined && cwd !== undefined && sessionPath.startsWith(cwd),
    selectedProfileDirectory: (): string => {
      const profileOptions = _state.profileOptions;
      return profileOptions?.profileDir ?? "";
    },
  };
}

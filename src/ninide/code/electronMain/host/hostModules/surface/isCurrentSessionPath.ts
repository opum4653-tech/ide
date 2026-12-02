/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export function isCurrentSessionPath(
  state: {
    session?: { sessionManager: { getSessionFile(): string | undefined } } | null;
    cwd?: string | null;
  },
  sessionPath: string | undefined,
  cwd: string | undefined,
): boolean {
  if (!sessionPath || !state.session || (cwd && cwd !== state.cwd)) return false;
  return state.session.sessionManager.getSessionFile() === sessionPath;
}

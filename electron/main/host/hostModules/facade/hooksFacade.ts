/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { requestHookPermission as requestHookPermissionImpl } from "../hookPermission";

export function buildHooksFacade() {
  return {
    requestHookPermission: (title: string, message: string, request?: unknown) =>
      requestHookPermissionImpl(title, message, request as never),
    disposeActiveHookProcesses: () => undefined,
    drainActiveHookProcesses: () => undefined,
  };
}

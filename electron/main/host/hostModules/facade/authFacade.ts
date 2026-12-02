/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { authStatus as authStatusImpl } from "../agentModel";
import { providerCatalog as providerCatalogImpl } from "../agentModel";

export function buildAuthFacade() {
  return {
    authStatus: async () => authStatusImpl(),
    providerCatalog: async () => providerCatalogImpl(),
  };
}

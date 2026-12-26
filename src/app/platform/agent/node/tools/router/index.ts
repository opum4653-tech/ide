/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { createRouterController } from "./toolSearch";

export default function appRouter(): ExtensionFactory {
  return (ninsorAgent: ExtensionAPI) => {
    createRouterController(ninsorAgent);
  };
}

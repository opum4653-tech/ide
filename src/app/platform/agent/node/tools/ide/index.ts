/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { registerIdeCommandAndPluginTools } from "./commands";
import { registerMarketplaceTools } from "./marketplace";
import { registerIdeWorkspaceTools } from "./workspace";

export interface IdeToolsConfig {
  cwd?: string;
}

export default function appIdeTools(_config: IdeToolsConfig = {}): ExtensionFactory {
  return (ninsorAgent: ExtensionAPI) => {
    registerIdeWorkspaceTools(ninsorAgent);
    registerIdeCommandAndPluginTools(ninsorAgent);
    registerMarketplaceTools(ninsorAgent);
  };
}

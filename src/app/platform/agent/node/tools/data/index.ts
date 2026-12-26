/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../../host/core/hostPaths";
import { registerConfigDataTools } from "./config";
import { registerNetAndUtilityTools } from "./net";
import { registerSqliteTools } from "./sqlite";

export interface DataToolsConfig {
  cwd?: string;
}

export default function appDataTools(config: DataToolsConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? defaultAgentWorkspaceDir());
  return (ninsorAgent: ExtensionAPI) => {
    registerSqliteTools(ninsorAgent, baseCwd);
    registerConfigDataTools(ninsorAgent, baseCwd);
    registerNetAndUtilityTools(ninsorAgent);
  };
}

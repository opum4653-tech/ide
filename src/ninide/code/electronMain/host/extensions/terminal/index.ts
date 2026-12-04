/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../../hostModules/core/hostPaths";
import { registerProcAndEnvTools } from "./procTools";
import { registerPtyTools } from "./ptyTools";

export interface TermToolsConfig {
  cwd?: string;
}

export default function ninIDETermTools(config: TermToolsConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? defaultAgentWorkspaceDir());
  return (pi: ExtensionAPI) => {
    registerPtyTools(pi, baseCwd);
    registerProcAndEnvTools(pi, baseCwd);
  };
}

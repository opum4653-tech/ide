/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../../hostModules/core/hostPaths";
import { registerAstNavigationTools } from "./outline";
import { registerAstRefactorTools } from "./refactor";

export interface AstToolsConfig {
  cwd?: string;
}

export default function ninIDEAstTools(config: AstToolsConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? defaultAgentWorkspaceDir());
  return (pi: ExtensionAPI) => {
    registerAstNavigationTools(pi, baseCwd);
    registerAstRefactorTools(pi, baseCwd);
  };
}

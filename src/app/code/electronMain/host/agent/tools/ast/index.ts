/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../../mainAgent/core/hostPaths";
import { registerLspDiagnosticsTools } from "./lsp";
import { registerLspSymbolTools } from "./lspSymbols";
import { registerAstNavigationTools } from "./outline";
import { registerAstRefactorTools } from "./refactor";
import { registerAstSymbolEditTools } from "./symbolEdit";
import { registerAstWorkspaceSymbolTools } from "./symbols";

export interface AstToolsConfig {
  cwd?: string;
}

export default function appAstTools(config: AstToolsConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? defaultAgentWorkspaceDir());
  return (pi: ExtensionAPI) => {
    registerAstNavigationTools(pi, baseCwd);
    registerAstRefactorTools(pi, baseCwd);
    registerAstSymbolEditTools(pi, baseCwd);
    registerAstWorkspaceSymbolTools(pi, baseCwd);
    registerLspDiagnosticsTools(pi, baseCwd);
    registerLspSymbolTools(pi, baseCwd);
  };
}

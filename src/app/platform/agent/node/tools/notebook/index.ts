/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../../host/core/hostPaths";
import { registerNotebookEditTools } from "./edit";
import { registerNotebookInspectTools } from "./inspect";
import { registerNotebookRunTools } from "./run";

export interface NotebookToolsConfig {
  cwd?: string;
}

export default function appNotebookTools(config: NotebookToolsConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? defaultAgentWorkspaceDir());
  return (ninsorAgent: ExtensionAPI) => {
    registerNotebookInspectTools(ninsorAgent, baseCwd);
    registerNotebookEditTools(ninsorAgent, baseCwd);
    registerNotebookRunTools(ninsorAgent, baseCwd);
  };
}

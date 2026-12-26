/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../../host/core/hostPaths";
import { registerMonitorTool } from "./monitor/monitorTool";
import { registerProcAndEnvTools } from "./pty/procTools";
import { registerPtyTools } from "./pty/ptyTools";

export interface TermToolsConfig {
  cwd?: string;
}

export default function appTermTools(config: TermToolsConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? defaultAgentWorkspaceDir());
  return (ninsorAgent: ExtensionAPI) => {
    registerPtyTools(ninsorAgent, baseCwd);
    registerProcAndEnvTools(ninsorAgent, baseCwd);
    registerMonitorTool(ninsorAgent, baseCwd);
  };
}

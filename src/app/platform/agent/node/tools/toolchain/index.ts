/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../../host/core/hostPaths";
import { registerPackageTools } from "./packages/packageTools";
import { registerWorkspaceTaskTools } from "./tasks/tasks";
import { registerTestAndBuildTools } from "./build/testBuild";
import { registerWatchTools } from "./tasks/watch";

export interface BuildToolsConfig {
  cwd?: string;
}

export default function appBuildTools(config: BuildToolsConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? defaultAgentWorkspaceDir());
  return (ninsorAgent: ExtensionAPI) => {
    registerTestAndBuildTools(ninsorAgent, baseCwd);
    registerPackageTools(ninsorAgent, baseCwd);
    registerWorkspaceTaskTools(ninsorAgent, baseCwd);
    registerWatchTools(ninsorAgent, baseCwd);
  };
}

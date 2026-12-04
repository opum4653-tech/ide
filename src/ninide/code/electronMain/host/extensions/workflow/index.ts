/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../../hostModules/core/hostPaths";
import { registerCheckpointAndSessionTools } from "./checkpoints";
import { registerPlanAndArtifactTools } from "./planTasks";

export interface FlowToolsConfig {
  cwd?: string;
}

export default function ninIDEFlowTools(config: FlowToolsConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? defaultAgentWorkspaceDir());
  return (pi: ExtensionAPI) => {
    registerPlanAndArtifactTools(pi, baseCwd);
    registerCheckpointAndSessionTools(pi, baseCwd);
  };
}

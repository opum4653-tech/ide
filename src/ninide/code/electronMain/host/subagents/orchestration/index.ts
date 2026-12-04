/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../../hostModules/core/hostPaths";
import { registerSubagentControlTools } from "./agents";
import { registerAutomationScheduleTools } from "./automation";
import { registerKnowledgeTools } from "./knowledge";
import { registerWorktreeSwarmTools } from "./swarm";

export interface OrchToolsConfig {
  cwd?: string;
}

export { registerSubagentControlTools } from "./agents";
export { registerAutomationScheduleTools } from "./automation";
export { registerKnowledgeTools } from "./knowledge";
export { runIsolatedWorktreeWorkers, registerWorktreeSwarmTools, type WorktreeWorkerTask, type WorktreeWorkerResult } from "./swarm";

export default function ninIDEOrchTools(config: OrchToolsConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? defaultAgentWorkspaceDir());
  return (pi: ExtensionAPI) => {
    registerKnowledgeTools(pi, baseCwd);
    registerSubagentControlTools(pi);
    registerAutomationScheduleTools(pi, baseCwd);
    registerWorktreeSwarmTools(pi, baseCwd);
  };
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { registerOrchestrationTools } from "./agents";
import { registerKnowledgeTools } from "./knowledge";
import { registerWorktreeSwarmTools } from "./worktreeSwarm";

export interface OrchToolsConfig {
  cwd?: string;
}

export default function ninIDEOrchTools(config: OrchToolsConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? process.cwd());
  return (pi: ExtensionAPI) => {
    registerKnowledgeTools(pi, baseCwd);
    registerOrchestrationTools(pi, baseCwd);
    registerWorktreeSwarmTools(pi, baseCwd);
  };
}

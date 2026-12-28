/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../../agent/agentPaths";
import { registerSubagentControlTools } from "./agents";
import { registerAgentTeamTools } from "./agentTeam";
import { registerKnowledgeTools } from "./knowledge";
import { registerWorktreeSwarmTools } from "./swarm";
import { registerVerificationTools } from "./verify";
import { registerTeamTools } from "@app/agents/team/tools";

export interface OrchToolsConfig {
  cwd?: string;
}

export { registerSubagentControlTools } from "./agents";
export { registerAgentTeamTools } from "./agentTeam";
export {
  BUILTIN_SUBAGENTS,
  buildSubagentGoal,
  getSubagentPreset,
  listSubagentPresets,
  parseAgentMarkdown,
  type SubagentPreset,
} from "../common/agentCatalog";
export { registerKnowledgeTools } from "./knowledge";
export { runIsolatedWorktreeWorkers, registerWorktreeSwarmTools, type WorktreeWorkerTask, type WorktreeWorkerResult } from "./swarm";
export { registerVerificationTools } from "./verify";

export default function appOrchTools(config: OrchToolsConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? defaultAgentWorkspaceDir());
  return (ninsorAgent: ExtensionAPI) => {
    registerKnowledgeTools(ninsorAgent, baseCwd);
    registerSubagentControlTools(ninsorAgent, baseCwd);
    registerAgentTeamTools(ninsorAgent, baseCwd);
    registerWorktreeSwarmTools(ninsorAgent, baseCwd);
    registerVerificationTools(ninsorAgent, baseCwd);
    registerTeamTools(ninsorAgent, baseCwd);
  };
}

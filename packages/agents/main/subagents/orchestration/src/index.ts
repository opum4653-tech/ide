/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../../../src/core/hostPaths";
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
} from "../../common/src/agentCatalog";
export { registerKnowledgeTools } from "./knowledge";
export { runIsolatedWorktreeWorkers, registerWorktreeSwarmTools, type WorktreeWorkerTask, type WorktreeWorkerResult } from "./swarm";
export { registerVerificationTools } from "./verify";

export default function appOrchTools(config: OrchToolsConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? defaultAgentWorkspaceDir());
  return (pi: ExtensionAPI) => {
    registerKnowledgeTools(pi, baseCwd);
    registerSubagentControlTools(pi);
    registerAgentTeamTools(pi, baseCwd);
    registerWorktreeSwarmTools(pi, baseCwd);
    registerVerificationTools(pi, baseCwd);
    registerTeamTools(pi, baseCwd);
  };
}

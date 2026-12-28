/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../agent/agentPaths";
import { registerPromptCacheControl } from "./cacheControl";
import { registerCodebaseSearchTool } from "./chunkIndex";
import { registerSmartCompaction } from "./compaction";
import { registerCompactionTrigger } from "./compactionTrigger";
import { registerPromptBuilder } from "./promptBuilder";
import { registerFastSearchTools } from "../search/searchTools";
import { registerMultiEditTool } from "../tools/fs/write/multiEditTool";
import { registerExecutionSubagent } from "../subagents/execution/runtimeIndex";
import { registerSearchSubagent } from "../subagents/search/runtimeIndex";
import { registerComputerUseSubagent } from "../subagents/computerUse";
import { registerTestFailureTool } from "../tools/toolchain/build/testFailureTool";

export interface ContextEngineConfig {
  cwd?: string;
  skipPromptHook?: boolean;
}

export default function appContextEngine(config: ContextEngineConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? defaultAgentWorkspaceDir());
  return (ninsorAgent: ExtensionAPI) => {
    if (!config.skipPromptHook) {
      registerPromptBuilder(ninsorAgent, baseCwd);
    }
    registerPromptCacheControl(ninsorAgent);
    registerSmartCompaction(ninsorAgent, baseCwd);
    registerCompactionTrigger(ninsorAgent, baseCwd);
    registerFastSearchTools(ninsorAgent, baseCwd);
    registerCodebaseSearchTool(ninsorAgent, baseCwd);
    registerTestFailureTool(ninsorAgent, baseCwd);
    registerMultiEditTool(ninsorAgent, baseCwd);
    registerSearchSubagent(ninsorAgent, baseCwd);
    registerExecutionSubagent(ninsorAgent, baseCwd);
    registerComputerUseSubagent(ninsorAgent);
  };
}

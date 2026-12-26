/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../../../../platform/agent/node/host/core/hostPaths";
import { registerPromptCacheControl } from "./cacheControl";
import { registerCodebaseSearchTool } from "./chunkIndex";
import { registerSmartCompaction } from "./compaction";
import { registerCompactionTrigger } from "./compactionTrigger";
import { registerPromptBuilder } from "./promptBuilder";
import { registerFastSearchTools } from "../search/searchTools";
import { registerMultiEditTool } from "../../../../platform/agent/node/tools/fs/write/multiEditTool";
import { registerExecutionSubagent } from "../../../../platform/agent/node/subagents/execution/runtimeIndex";
import { registerSearchSubagent } from "../../../../platform/agent/node/subagents/search/runtimeIndex";
import { registerTestFailureTool } from "../../../../platform/agent/node/tools/toolchain/build/testFailureTool";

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
  };
}

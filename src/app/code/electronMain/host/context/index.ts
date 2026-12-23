/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../../../../../../packages/agents/main/src/core/hostPaths";
import { registerPromptCacheControl } from "./cacheControl";
import { registerCodebaseSearchTool } from "./chunkIndex";
import { registerSmartCompaction } from "./compaction";
import { registerCompactionTrigger } from "./compactionTrigger";
import { registerPromptBuilder } from "./promptBuilder";
import { registerFastSearchTools } from "../search/searchTools";
import { registerMultiEditTool } from "../../../../../../packages/agents/tools/src/fs/write/multiEditTool";
import { registerExecutionSubagent } from "../../../../../../packages/agents/main/subagents/execution/src";
import { registerSearchSubagent } from "../../../../../../packages/agents/main/subagents/search/src";
import { registerTestFailureTool } from "../../../../../../packages/agents/tools/src/toolchain/build/testFailureTool";

export interface ContextEngineConfig {
  cwd?: string;
  skipPromptHook?: boolean;
}

export default function appContextEngine(config: ContextEngineConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? defaultAgentWorkspaceDir());
  return (pi: ExtensionAPI) => {
    if (!config.skipPromptHook) {
      registerPromptBuilder(pi, baseCwd);
    }
    registerPromptCacheControl(pi);
    registerSmartCompaction(pi, baseCwd);
    registerCompactionTrigger(pi, baseCwd);
    registerFastSearchTools(pi, baseCwd);
    registerCodebaseSearchTool(pi, baseCwd);
    registerTestFailureTool(pi, baseCwd);
    registerMultiEditTool(pi, baseCwd);
    registerSearchSubagent(pi, baseCwd);
    registerExecutionSubagent(pi, baseCwd);
  };
}

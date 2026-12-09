/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../mainAgent/core/hostPaths";
import { registerPromptCacheControl } from "./cacheControl";
import { registerCodebaseSearchTool } from "./chunkIndex";
import { registerSmartCompaction } from "./compaction";
import { registerCompactionTrigger } from "./compactionTrigger";
import { registerPromptBuilder } from "./promptBuilder";
import { registerFastSearchTools } from "../search/searchTools";
import { registerMultiEditTool } from "../tools/fs/multiEditTool";
import { registerExecutionSubagent } from "../subagents/execution";
import { registerSearchSubagent } from "../subagents/search";
import { registerTestFailureTool } from "../tools/toolchain/testFailureTool";
import { registerTodoListTool } from "../tools/workflow/todoTool";

export interface ContextEngineConfig {
  cwd?: string;
}

export default function appContextEngine(config: ContextEngineConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? defaultAgentWorkspaceDir());
  return (pi: ExtensionAPI) => {
    registerPromptBuilder(pi, baseCwd);
    registerPromptCacheControl(pi);
    registerSmartCompaction(pi, baseCwd);
    registerCompactionTrigger(pi, baseCwd);
    registerFastSearchTools(pi, baseCwd);
    registerCodebaseSearchTool(pi, baseCwd);
    registerTestFailureTool(pi, baseCwd);
    registerMultiEditTool(pi, baseCwd);
    registerSearchSubagent(pi, baseCwd);
    registerExecutionSubagent(pi, baseCwd);
    registerTodoListTool(pi, baseCwd);
  };
}

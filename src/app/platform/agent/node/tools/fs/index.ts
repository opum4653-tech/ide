/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../../host/core/hostPaths";
import { registerFsArchiveDocTools } from "./workspace/archive";
import { registerBulkFsEditTools } from "./write/bulkEdit";
import { registerFsInspectTools } from "./read/inspect";
import { registerFsMutationTools } from "./write/mutate";
import { registerBoundedReadTool, registerReadBatchTool } from "./read/readBatch";
import { registerFsVisionTools } from "./read/vision";

export interface FsToolsConfig {
  cwd?: string;
}

export default function appFsTools(config: FsToolsConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? defaultAgentWorkspaceDir());
  return (ninsorAgent: ExtensionAPI) => {
    registerFsInspectTools(ninsorAgent, baseCwd);
    registerBoundedReadTool(ninsorAgent, baseCwd);
    registerReadBatchTool(ninsorAgent, baseCwd);
    registerFsMutationTools(ninsorAgent, baseCwd);
    registerBulkFsEditTools(ninsorAgent, baseCwd);
    registerFsArchiveDocTools(ninsorAgent, baseCwd);
    registerFsVisionTools(ninsorAgent, baseCwd);
  };
}

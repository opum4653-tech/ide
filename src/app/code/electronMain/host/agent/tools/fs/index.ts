/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../../mainAgent/core/hostPaths";
import { registerFsArchiveDocTools } from "./archive";
import { registerBulkFsEditTools } from "./bulkEdit";
import { registerFsInspectTools } from "./inspect";
import { registerFsMutationTools } from "./mutate";
import { registerBoundedReadTool, registerReadBatchTool } from "./readBatch";
import { registerFsVisionTools } from "./vision";

export interface FsToolsConfig {
  cwd?: string;
}

export default function appFsTools(config: FsToolsConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? defaultAgentWorkspaceDir());
  return (pi: ExtensionAPI) => {
    registerFsInspectTools(pi, baseCwd);
    registerBoundedReadTool(pi, baseCwd);
    registerReadBatchTool(pi, baseCwd);
    registerFsMutationTools(pi, baseCwd);
    registerBulkFsEditTools(pi, baseCwd);
    registerFsArchiveDocTools(pi, baseCwd);
    registerFsVisionTools(pi, baseCwd);
  };
}

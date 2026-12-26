/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../../host/core/hostPaths";
import { registerGitBranchTools } from "./branch/branches";
import { registerGitHistoryTools } from "./core/history";
import { registerGitRemoteSearchTools } from "./core/remoteSearch";
import { registerGitStageCommitTools } from "./commit/stageCommit";

export interface GitExtConfig {
  cwd?: string;
}

export default function appGitExt(config: GitExtConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? defaultAgentWorkspaceDir());
  return (ninsorAgent: ExtensionAPI) => {
    registerGitBranchTools(ninsorAgent, baseCwd);
    registerGitStageCommitTools(ninsorAgent, baseCwd);
    registerGitHistoryTools(ninsorAgent, baseCwd);
    registerGitRemoteSearchTools(ninsorAgent);
  };
}

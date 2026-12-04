/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../../hostModules/core/hostPaths";
import { registerGitBranchTools } from "./branches";
import { registerGitHistoryTools } from "./history";
import { registerGitStageCommitTools } from "./stageCommit";

export interface GitExtConfig {
  cwd?: string;
}

export default function ninIDEGitExt(config: GitExtConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? defaultAgentWorkspaceDir());
  return (pi: ExtensionAPI) => {
    registerGitBranchTools(pi, baseCwd);
    registerGitStageCommitTools(pi, baseCwd);
    registerGitHistoryTools(pi, baseCwd);
  };
}

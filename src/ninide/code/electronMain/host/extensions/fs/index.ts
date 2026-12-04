/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../../hostModules/core/hostPaths";
import { registerFsArchiveDocTools } from "./archive";
import { registerFsInspectTools } from "./inspect";
import { registerFsMutationTools } from "./mutate";

export interface FsToolsConfig {
  cwd?: string;
}

export default function ninIDEFsTools(config: FsToolsConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? defaultAgentWorkspaceDir());
  return (pi: ExtensionAPI) => {
    registerFsInspectTools(pi, baseCwd);
    registerFsMutationTools(pi, baseCwd);
    registerFsArchiveDocTools(pi, baseCwd);
  };
}

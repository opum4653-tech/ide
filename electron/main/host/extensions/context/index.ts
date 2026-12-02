/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { registerPromptCacheControl } from "./cacheControl";
import { registerSmartCompaction } from "./compaction";
import { registerPromptBuilder } from "./promptBuilder";

export interface ContextEngineConfig {
  cwd?: string;
}

export default function ninIDEContextEngine(config: ContextEngineConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? process.cwd());
  return (pi: ExtensionAPI) => {
    registerPromptBuilder(pi, baseCwd);
    registerPromptCacheControl(pi);
    registerSmartCompaction(pi, baseCwd);
  };
}

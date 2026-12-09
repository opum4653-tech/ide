/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../../mainAgent/core/hostPaths";
import { registerAutoFormat } from "../fs/autoFormat";
import { registerEditHealingInterceptor } from "./editInterceptor";
import { registerFileContextGuard } from "./fileContextGuard";
import { registerLoopBreaker } from "./loopBreaker";
import { registerPostEditVerify } from "./postEditVerify";
import { registerSecretScrubber } from "./secretScrubber";
import { registerShellAstGuard } from "./shellAstGuard";

export interface GuardConfig {
  cwd?: string;
  onBeforeMutation?: (sessionId: string, toolCallId: string, toolName: string, input: unknown) => Promise<void>;
}

export default function appGuard(config: GuardConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? defaultAgentWorkspaceDir());
  return (pi: ExtensionAPI) => {
    registerEditHealingInterceptor(pi, baseCwd);
    registerShellAstGuard(pi, baseCwd);
    registerFileContextGuard(pi, baseCwd);
    registerLoopBreaker(pi, baseCwd);
    registerSecretScrubber(pi);
    registerPostEditVerify(pi, baseCwd, config.onBeforeMutation);
    registerAutoFormat(pi, baseCwd);
  };
}

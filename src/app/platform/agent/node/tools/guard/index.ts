/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../../host/core/hostPaths";
import { registerAutoFormat } from "../fs/write/autoFormat";
import { registerEditHealingInterceptor } from "./runtime/editInterceptor";
import { registerFileContextGuard } from "./security/fileContextGuard";
import { registerLoopBreaker } from "./runtime/loopBreaker";
import { registerPostEditVerify } from "./verify/postEditVerify";
import { registerSecretScrubber } from "./security/secretScrubber";
import { registerShellAstGuard } from "./security/shellAstGuard";

export interface GuardConfig {
  cwd?: string;
  onBeforeMutation?: (sessionId: string, toolCallId: string, toolName: string, input: unknown) => Promise<void>;
}

export default function appGuard(config: GuardConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? defaultAgentWorkspaceDir());
  return (ninsorAgent: ExtensionAPI) => {
    registerEditHealingInterceptor(ninsorAgent, baseCwd);
    registerShellAstGuard(ninsorAgent, baseCwd);
    registerFileContextGuard(ninsorAgent, baseCwd);
    registerLoopBreaker(ninsorAgent, baseCwd);
    registerSecretScrubber(ninsorAgent);
    registerPostEditVerify(ninsorAgent, baseCwd, config.onBeforeMutation);
    registerAutoFormat(ninsorAgent, baseCwd);
  };
}

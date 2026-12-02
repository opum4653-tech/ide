/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { registerLoopBreaker } from "./loopBreaker";
import { registerPostEditVerify } from "./postEditVerify";
import { registerSecretScrubber } from "./secretScrubber";

export interface GuardConfig {
  cwd?: string;
}

export default function ninIDEGuard(config: GuardConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? process.cwd());
  return (pi: ExtensionAPI) => {
    registerLoopBreaker(pi);
    registerSecretScrubber(pi);
    registerPostEditVerify(pi, baseCwd);
  };
}

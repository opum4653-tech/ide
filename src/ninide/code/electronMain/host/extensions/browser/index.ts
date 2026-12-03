/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { registerBrowserInspectTools } from "./inspect";
import { registerBrowserInteractTools } from "./interact";
import { registerInAppBrowserTool } from "./webviewTool";

export interface BrowserToolsConfig {
  cwd?: string;
}

export default function ninIDEBrowserTools(config: BrowserToolsConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? process.cwd());
  return (pi: ExtensionAPI) => {
    registerBrowserInteractTools(pi, baseCwd);
    registerBrowserInspectTools(pi, baseCwd);
    registerInAppBrowserTool(pi);
  };
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import {
  CHROME_AGENT_TOOL_NAME,
  CHROME_AGENT_TOOL_SPEC,
  EXTERNAL_BROWSER_TOOL_NAME,
  EXTERNAL_BROWSER_TOOL_SPEC,
  registerChromeExtensionAgentTool,
  registerExternalBrowserAgentTool,
  type ChromeExtensionExecutor,
  type ExternalBrowserExecutor,
} from "../../../main/subagents/browser/src";

export interface BrowserToolsConfig {
  cwd?: string;
  extensionExecutor?: ChromeExtensionExecutor;
  externalExecutor?: ExternalBrowserExecutor;
}

export {
  CHROME_AGENT_TOOL_NAME,
  CHROME_AGENT_TOOL_SPEC,
  EXTERNAL_BROWSER_TOOL_NAME,
  EXTERNAL_BROWSER_TOOL_SPEC,
};
export type { ChromeExtensionExecutor, ExternalBrowserExecutor };

export default function appBrowserTools(config: BrowserToolsConfig = {}): ExtensionFactory {
  return (pi: ExtensionAPI) => {
    registerChromeExtensionAgentTool(pi, config.extensionExecutor);
    registerExternalBrowserAgentTool(pi, config.externalExecutor);
  };
}

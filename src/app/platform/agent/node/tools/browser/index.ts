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
} from "../../subagents/browser/runtimeIndex";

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
  return (ninsorAgent: ExtensionAPI) => {
    registerChromeExtensionAgentTool(ninsorAgent, config.extensionExecutor);
    registerExternalBrowserAgentTool(ninsorAgent, config.externalExecutor);
  };
}

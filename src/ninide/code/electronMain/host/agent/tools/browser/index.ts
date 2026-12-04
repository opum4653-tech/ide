/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { registerUnifiedBrowserTools, type BrowserToolDispatcher } from "./registry";
import { BROWSER_AGENT_TOOL_NAME, BROWSER_AGENT_TOOL_SPEC, registerBrowserAgentTool, type BrowserSubagentExecutor } from "../../subagents/browser";
import { BROWSER_TOOL_NAMES, BROWSER_TOOL_SPECS } from "./schemas";

export interface BrowserToolsConfig {
  cwd?: string;
  dispatcher?: BrowserToolDispatcher;
  subagentExecutor?: BrowserSubagentExecutor;
}

export { BROWSER_AGENT_TOOL_NAME, BROWSER_AGENT_TOOL_SPEC, BROWSER_TOOL_NAMES, BROWSER_TOOL_SPECS, registerUnifiedBrowserTools };
export type { BrowserSubagentExecutor, BrowserToolDispatcher };
export { createBrowserMcpExporter } from "./mcpBridge";

export default function ninIDEBrowserTools(config: BrowserToolsConfig = {}): ExtensionFactory {
  return (pi: ExtensionAPI) => {
    registerBrowserAgentTool(pi, config.subagentExecutor);
  };
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export { BROWSER_SUBAGENT_SYSTEM_PROMPT, buildBrowserSubagentTaskPrompt } from "./prompt";
export {
  runBrowserSubagentTask,
  type BrowserSubagentDeps,
  type BrowserSubagentRequest,
  type BrowserSubagentResult,
  type BrowserSubagentStepSummary,
} from "./runner";
export {
  BROWSER_AGENT_TOOL_NAME,
  BROWSER_AGENT_TOOL_SPEC,
  registerBrowserAgentTool,
  type BrowserSubagentExecutor,
} from "./tool";

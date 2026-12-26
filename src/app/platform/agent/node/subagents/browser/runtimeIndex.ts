/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export { inspectExtension, type ExtensionInspection, type ExtensionManifestSummary } from "./extensionInspect";
export { EXTENSION_SUBAGENT_SYSTEM_PROMPT, buildExtensionSubagentTaskPrompt } from "./extensionPrompt";
export {
  runChromeExtensionTask,
  type ChromeExtensionRequest,
  type ChromeExtensionResult,
  type ChromeExtensionStep,
} from "./extensionRunner";
export {
  CHROME_AGENT_TOOL_NAME,
  CHROME_AGENT_TOOL_SPEC,
  registerChromeExtensionAgentTool,
  type ChromeExtensionExecutor,
} from "./extensionTool";
export {
  EXTERNAL_BROWSER_COMMAND_SPECS,
  type ExternalBrowserCommandSpec,
} from "./externalCommandSpecs";
export { EXTERNAL_BROWSER_SYSTEM_PROMPT, buildExternalBrowserTaskPrompt } from "./externalPrompt";
export {
  runExternalBrowserTask,
  type ExternalBrowserRequest,
  type ExternalBrowserResult,
  type ExternalBrowserStep,
} from "./externalRunner";
export {
  EXTERNAL_BROWSER_TOOL_NAME,
  EXTERNAL_BROWSER_TOOL_SPEC,
  registerExternalBrowserAgentTool,
  type ExternalBrowserExecutor,
} from "./externalTool";

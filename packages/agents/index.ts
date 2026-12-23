/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export {
  configureAgentHost,
  getAgentHostDeps,
  resetAgentHost,
  type AgentHostDeps,
  type DiagnosticsPort,
  type PermissionBridgePort,
  type ContinuationPort,
  type ModelConfigPort,
} from "./contracts/src";
export * from "./contracts/src/brainTypes";

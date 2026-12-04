/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentBridgeApi } from "../common/agentBridge";

export type AgentClient = Omit<AgentBridgeApi, "init"> & {
  initialize: AgentBridgeApi["init"];
};

export function createAgentClient(bridge: AgentBridgeApi): AgentClient {
  const { init, ...client } = bridge;
  return { ...client, initialize: init };
}

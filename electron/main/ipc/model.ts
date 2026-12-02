/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain } from "electron";

import type { AgentHostIpcDeps } from "./agentHostDeps";

export function registerModelIpc(deps: AgentHostIpcDeps): void {
  const { agentHost, ensureAgentHost } = deps;

  ipcMain.handle("agent:current-model", async () => {
    await ensureAgentHost();
    const model = agentHost.getModel();

    const placeholder = !model
      || !model.provider || !model.id
      || model.provider === "unknown" || model.id === "unknown";
    return placeholder ? null : model;
  });
  ipcMain.handle("agent:thinking-levels", async () => {
    await ensureAgentHost();
    return agentHost.getAvailableThinkingLevels();
  });
}

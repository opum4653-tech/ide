/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain } from "electron";

import { slotManager } from "../../../agentSlot/slotManager";
import type { AgentHostIpcDeps } from "./agentHostDeps";

function isSlotDisabled(): boolean {
  return process.env.APP_AGENT_DISABLED === "1" || process.env.APP_STANDALONE === "1" || slotManager.getSnapshot().status === "disabled";
}

export function registerModelIpc(deps: AgentHostIpcDeps): void {
  const { agentHost, ensureAgentHost } = deps;

  ipcMain.handle("agent:current-model", async () => {
    if (isSlotDisabled()) return null;
    await ensureAgentHost();
    const model = agentHost.getModel();

    const placeholder = !model
      || !model.provider || !model.id
      || model.provider === "unknown" || model.id === "unknown";
    return placeholder ? null : model;
  });
  ipcMain.handle("agent:thinking-levels", async () => {
    if (isSlotDisabled()) return [];
    await ensureAgentHost();
    return agentHost.getAvailableThinkingLevels();
  });
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain } from "electron";

import { slotManager } from "../../../agentSlot/slotManager";
import { recordValue } from "../../../ipc/validation";
import type { AgentHostIpcDeps } from "./agentHostDeps";

function isSlotDisabled(): boolean {
  return process.env.APP_AGENT_DISABLED === "1" || process.env.APP_STANDALONE === "1" || slotManager.getSnapshot().status === "disabled";
}

export function registerAgentInfoIpc(deps: AgentHostIpcDeps): void {
  const { agentHost, ensureAgentHost } = deps;

  ipcMain.handle("agent:auth-status", async () => {
    if (isSlotDisabled()) return { ready: false, hasAuthFile: false, providers: [], reason: "Agent disabled" };
    await ensureAgentHost();
    return agentHost.authStatus();
  });
  ipcMain.handle("agent:commands-list", async () => {
    if (isSlotDisabled()) return [];
    await ensureAgentHost();
    return agentHost.listCommands();
  });
  ipcMain.handle("agent:providers-list", async () => {
    if (isSlotDisabled()) return [];
    await ensureAgentHost();
    return agentHost.providerCatalog();
  });
  ipcMain.handle("agent:resource-inventory", async () => {
    if (isSlotDisabled()) return { skills: [], extensions: [], prompts: [] };
    await ensureAgentHost();
    return agentHost.resourceInventory();
  });
  ipcMain.handle("internal_reload", async (_event, args?: { kind?: string }) => {
    if (args !== undefined) recordValue(args, "internal_reload payload");
    await ensureAgentHost();
    if (args?.kind === "skills" || args?.kind === "mcp_all" || args?.kind === "mcp_project") {
      await agentHost.reloadPiRuntime(`internal-reload:${args.kind}`);
    }
    return { ok: true, kind: args?.kind ?? "unknown" };
  });
}

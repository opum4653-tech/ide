 









import { ipcMain } from "electron";

import type { AgentHostIpcDeps } from "./_agent-host-deps";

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
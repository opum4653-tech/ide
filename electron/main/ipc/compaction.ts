/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain } from "electron";

import {
  recordValue,
  requiredString,
} from "./validation";
import type { AgentHostIpcDeps } from "./agentHostDeps";

export function registerCompactionIpc(deps: AgentHostIpcDeps): void {
  const { agentHost, ensureAgentHost } = deps;

  ipcMain.handle("agent:compaction-settings", async () => {
    await ensureAgentHost();
    return agentHost.getCompactionSettings();
  });
  ipcMain.handle("agent:session-stats", async () => {
    await ensureAgentHost();
    return agentHost.getSessionStats();
  });
  ipcMain.handle("agent:session-tree", async () => {
    await ensureAgentHost();
    return agentHost.getSessionTree();
  });
  ipcMain.handle("pi_set_session_expert", async (_e, args: { sessionId: string; expertId: string; expertName: string; avatarLocal?: string }) => {
    await ensureAgentHost();
    const input = recordValue(args, "session expert payload");
    return agentHost.setSessionExpert(
      requiredString(input.sessionId, "session id"),
      {
        expertId: requiredString(input.expertId, "expert id"),
        expertName: requiredString(input.expertName, "expert name"),
        avatarLocal: input.avatarLocal === undefined ? undefined : (typeof input.avatarLocal === "string" ? input.avatarLocal : undefined),
      },
    );
  });
  ipcMain.handle("pi_clear_session_expert", async (_e, args: { sessionId: string }) => {
    await ensureAgentHost();
    return agentHost.setSessionExpert(requiredString(recordValue(args, "session expert payload").sessionId, "session id"), null);
  });
}

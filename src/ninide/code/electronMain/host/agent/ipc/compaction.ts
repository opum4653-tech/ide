/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain } from "electron";

import {
  optionalString,
  recordValue,
  requiredString,
} from "../../../ipc/validation";
import type { AgentHostIpcDeps } from "./agentHostDeps";

export function registerCompactionIpc(deps: AgentHostIpcDeps): void {
  const { agentHost, ensureAgentHost } = deps;

  const extractSessionId = (args: unknown, context: string): string | undefined => {
    if (args === undefined || args === null) return undefined;
    if (typeof args === "string") return optionalString(args, "sessionId");
    const payload = recordValue(args, context);
    return payload.sessionId === undefined ? undefined : requiredString(payload.sessionId, "sessionId");
  };

  ipcMain.handle("agent:compaction-settings", async (_e, args?: { sessionId?: string } | string) => {
    await ensureAgentHost();
    const sessionId = extractSessionId(args, "agent:compaction-settings payload");
    return agentHost.getCompactionSettings(sessionId);
  });
  ipcMain.handle("agent:session-stats", async (_e, args?: { sessionId?: string } | string) => {
    await ensureAgentHost();
    const sessionId = extractSessionId(args, "agent:session-stats payload");
    return agentHost.getSessionStats(sessionId);
  });
  ipcMain.handle("agent:session-tree", async (_e, args?: { sessionId?: string } | string) => {
    await ensureAgentHost();
    const sessionId = extractSessionId(args, "agent:session-tree payload");
    return agentHost.getSessionTree(sessionId);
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

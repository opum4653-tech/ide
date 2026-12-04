/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain } from "electron";

import { parseDeepSeekCordisInvokeRequest } from "@ninide/platform-agent/common";
import type { AgentHostIpcDeps } from "./agentHostDeps";

export function registerDeepSeekIpc(deps: AgentHostIpcDeps): void {
  const { agentHost, ensureAgentHost } = deps;

  ipcMain.handle("agent:deepseek-cordis-snapshot", async () => {
    await ensureAgentHost();
    return agentHost.deepSeekCordisSnapshot();
  });
  ipcMain.handle("agent:deepseek-pi-describe", async () => {
    await ensureAgentHost();
    return agentHost.deepSeekPiBridgeDescription();
  });
  ipcMain.handle("agent:deepseek-cordis-invoke", async (_e, args: unknown) => {
    const payload = parseDeepSeekCordisInvokeRequest(args);
    return agentHost.invokeDeepSeekCordis({
      service: payload.service,
      method: payload.method,
      ...(payload.args === undefined ? {} : { args: payload.args }),
      ...(payload.parameters === undefined ? {} : { parameters: [...payload.parameters] }),
    });
  });
}

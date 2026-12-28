/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain } from "electron";

import { writeAgentPresetDefault } from "../../../../platform/agent/node/extensions/extensionResources";
import {
  absolutePath,
  recordValue,
  requiredString,
} from "../validation";
import type { AgentHostIpcDeps } from "./agentHostDeps";

export function registerPresetIpc(deps: AgentHostIpcDeps): void {
  const { agentHost, ensureAgentHost } = deps;

  ipcMain.handle("agent:presets-list", async (_e, input?: unknown) => {
    const cwd = input === undefined || input === null ? agentHost.getCwd() : absolutePath(String(input), "cwd");
    return agentHost.listAgentPresets(cwd);
  });
  ipcMain.handle("agent:preset-current", async () => {
    await ensureAgentHost();
    return { id: agentHost.currentAgentPreset() };
  });
  ipcMain.handle("agent:preset-select", async (_e, input?: unknown) => {
    const payload = recordValue(input, "preset selection payload");
    const id = requiredString(payload.id, "id");
    return agentHost.selectAgentPreset(id);
  });
  ipcMain.handle("agent:preset-default-save", async (_e, input?: unknown) => {
    const payload = input === undefined || input === null ? {} : recordValue(input, "preset default payload");
    const id = payload.id === undefined || payload.id === null ? undefined : requiredString(payload.id, "id");
    return writeAgentPresetDefault(id);
  });
}

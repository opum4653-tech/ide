/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain, type BrowserWindow } from "electron";
import type { AgentPromptRequest } from "@app/platform-agent/common";
import { slotManager } from "../agentSlot/slotManager";
import { optionalString, recordValue, requiredString } from "./validation";

export function registerAgentSlotIpc(getWindow: () => BrowserWindow | null): void {
  slotManager.setRendererEventSender((channel, payload) => {
    const win = getWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  });

  ipcMain.handle("agent:slot-snapshot", async () => {
    return slotManager.getSnapshot();
  });

  ipcMain.handle("agent:slot-list", async () => {
    return slotManager.listProviders();
  });

  ipcMain.handle("agent:slot-select", async (_e, args?: unknown) => {
    const input = args === undefined || args === null ? {} : recordValue(args, "agent:slot-select payload");
    const rawProvider = input.providerId;
    const providerId = rawProvider === null || rawProvider === undefined || rawProvider === ""
      ? null
      : requiredString(rawProvider, "providerId");
    const reason = optionalString(input.reason, "reason");
    const snapshot = await slotManager.selectProvider(providerId, reason);
    if (snapshot.activeProviderId) {
      await slotManager.initActive();
    }
    return snapshot;
  });

  ipcMain.handle("agent:slot-init", async (_e, args?: unknown) => {
    const input = args === undefined || args === null ? {} : recordValue(args, "agent:slot-init payload");
    const cwd = optionalString(input.cwd, "cwd");
    return slotManager.initActive(cwd ? { cwd } : undefined);
  });

  ipcMain.handle("agent:slot-prompt", async (_e, args?: unknown) => {
    const input = recordValue(args, "agent:slot-prompt payload");
    const request: AgentPromptRequest = {
      prompt: requiredString(input.prompt, "prompt"),
      ...(optionalString(input.sessionId, "sessionId") ? { sessionId: optionalString(input.sessionId, "sessionId") } : {}),
      ...(optionalString(input.cwd, "cwd") ? { cwd: optionalString(input.cwd, "cwd") } : {}),
      ...(optionalString(input.modelId, "modelId") ? { modelId: optionalString(input.modelId, "modelId") } : {}),
    };
    return slotManager.sendSlotPrompt(request);
  });
}

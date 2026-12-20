/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain, type BrowserWindow } from "electron";

import { slotManager } from "../../../agentSlot/slotManager";
import { agentHost, ensureAgentHostLoaded } from "./agentHostProxy";
import { casdoorAuth } from "../../../casdoor/casdoorAuth";

import { registerAgentInfoIpc } from "./agentInfo";
import { registerBrainIpc } from "./brain";
import { registerCompactionIpc } from "./compaction";
import { registerDeepSeekIpc } from "./deepseek";
import { registerLifecycleIpc } from "./lifecycle";
import { registerModelIpc } from "./model";
import { registerPermissionIpc } from "./permission";
import { registerPluginIpc } from "./plugin";
import { registerPresetIpc } from "./preset";
import { registerProfileIpc } from "./profile";
import { registerPromptCycleIpc } from "./promptCycle";
import { registerProvidersIpc } from "./providers";
import { registerSessionMiscIpc } from "./sessionMisc";
import { registerSessionsIpc } from "./sessions";
import { registerStartupActionsIpc } from "./startupActions";
import { registerSessionTaskIpc, registerTaskIpc } from "./task";
import { registerWorkspaceIpc } from "./workspace";
import { registerBrowserIpc } from "../../../browser/ipc";
import type { AgentHostIpcDeps } from "./agentHostDeps";

export function registerAgentIpc(getWindow: () => BrowserWindow | null): void {
  const ensureAgentHost = async () => {
    if (process.env.APP_AGENT_DISABLED === "1" || process.env.APP_STANDALONE === "1" || slotManager.getSnapshot().status === "disabled") {
      throw new Error("No AI agent attached (standalone workspace mode). Enable an agent in Settings -> Agents.");
    }
    await ensureAgentHostLoaded();
    await agentHost.waitUntilReady();
  };

  const sharedDeps: AgentHostIpcDeps = {
    agentHost,
    casdoorAuth,
    ensureAgentHost,
    getWindow,
  };

  registerPresetIpc(sharedDeps);
  registerTaskIpc(sharedDeps);
   
  registerSessionTaskIpc(getWindow);
  registerPermissionIpc(sharedDeps);
  registerSessionMiscIpc(sharedDeps);
  registerAgentInfoIpc(sharedDeps);
  registerPluginIpc(sharedDeps);
  registerProfileIpc(sharedDeps);
  registerDeepSeekIpc(sharedDeps);
  registerProvidersIpc(sharedDeps);
  registerModelIpc(sharedDeps);
  registerCompactionIpc(sharedDeps);

  registerSessionsIpc(sharedDeps);
  registerStartupActionsIpc(sharedDeps);
  registerWorkspaceIpc(sharedDeps);
  registerLifecycleIpc(sharedDeps);
  registerPromptCycleIpc(sharedDeps);
  registerBrainIpc(sharedDeps);
  registerBrowserIpc(getWindow);

  void ipcMain;
}

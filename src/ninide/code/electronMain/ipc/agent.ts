/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain, type BrowserWindow } from "electron";

import { agentHost, ensureAgentHostLoaded } from "./agentHostProxy";
import { casdoorAuth } from "../casdoor/casdoorAuth";

import { registerAgentInfoIpc } from "./agentInfo";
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
import { registerWebviewBridgeIpc } from "../host/extensions/browser/webviewBridge";
import type { AgentHostIpcDeps } from "./agentHostDeps";

export function registerAgentIpc(getWindow: () => BrowserWindow | null): void {
  const ensureAgentHost = async () => {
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
   
  registerSessionTaskIpc();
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
  registerStartupActionsIpc();
  registerWorkspaceIpc(sharedDeps);
  registerLifecycleIpc(sharedDeps);
  registerPromptCycleIpc(sharedDeps);
  registerWebviewBridgeIpc(getWindow);

  void ipcMain;
}

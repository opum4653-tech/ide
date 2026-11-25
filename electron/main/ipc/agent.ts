 









































































import { ipcMain, type BrowserWindow } from "electron";

import { agentHost, ensureAgentHostLoaded } from "./agent-host-proxy";
import { casdoorAuth } from "../casdoor/casdoor-auth";
 
 
 
import { registerAgentInfoIpc } from "./agent-info";
import { registerCompactionIpc } from "./compaction";
import { registerDeepSeekIpc } from "./deepseek";
import { registerLifecycleIpc } from "./lifecycle";
import { registerModelIpc } from "./model";
import { registerPermissionIpc } from "./permission";
import { registerPluginIpc } from "./plugin";
import { registerPresetIpc } from "./preset";
import { registerProfileIpc } from "./profile";
import { registerPromptCycleIpc } from "./prompt-cycle";
import { registerProvidersIpc } from "./providers";
import { registerSessionMiscIpc } from "./session-misc";
import { registerSessionsIpc } from "./sessions";
import { registerSessionTaskIpc, registerTaskIpc } from "./task";
import { registerWorkspaceIpc } from "./workspace";
import type { AgentHostIpcDeps } from "./_agent-host-deps";

 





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
  registerWorkspaceIpc(sharedDeps);
  registerLifecycleIpc(sharedDeps);
  registerPromptCycleIpc(sharedDeps);

   
   
   
   
  void ipcMain;
}

 














import type { BrowserWindow } from "electron";
import type { AgentHostFacade } from "../agent/host-modules/bootstrap/build-agent-host-facade";
import type { CasdoorAuthService } from "../casdoor/casdoor-auth";

 




export type AgentHostShape = AgentHostFacade;

 



export type CasdoorAuthShape = CasdoorAuthService;

export interface AgentHostIpcDeps {
   
  ensureAgentHost: () => Promise<void>;
   
  agentHost: AgentHostShape;
   



  casdoorAuth: CasdoorAuthShape;
   
  inflightAbortControllers?: Map<string, AbortController>;
   
  awaitExtensionsBound?: () => Promise<void>;
   
  getWindow: () => BrowserWindow | null;
}
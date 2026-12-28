/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { BrowserWindow } from "electron";
import type { AgentHostFacade } from "../../../../platform/agent/node/agent/buildAgentFacade";
import type { CasdoorAuthService } from "../../authentication/casdoorAuth";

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

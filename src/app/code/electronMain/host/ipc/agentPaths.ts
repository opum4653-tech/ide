/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain } from "electron";
import { homedir } from "node:os";

import { agentHome, isNinsorAgentDirPinnedByUs, userAgentsHome } from "@app/storage";

export interface AgentPathsSnapshot {
   
  home: string;
   
  homeDisplay: string;

  agents: string;
   
  agentsDisplay: string;
  experts: string;
  mcpConfig: string;
  models: string;
  auth: string;
  sessions: string;
   
  extensions: string;
   
  plugins: string;
   
  fromEnv: boolean;

  ninsorAgentAgentDir: string;
   
  ninsorAgentAgentDirPinnedByUs: boolean;
}

function toDisplay(value: string, home: string): string {
  if (home && value.startsWith(home)) return `~${value.slice(home.length)}`;
  return value;
}

export function describeAgentPaths(): AgentPathsSnapshot {
  const home = agentHome();
  const userHome = homedir();
  const join = (...segments: string[]) => [home.replace(/\/+$/, ""), ...segments].join("/");

  const agentsAbsolute = userAgentsHome();

  const fromEnv = Boolean(process.env.APP_AGENT_DIR)
    || Boolean(process.env.APP_USER_AGENTS_DIR)
    || (Boolean(process.env.PI_CODING_AGENT_DIR) && !isNinsorAgentDirPinnedByUs());
  return {
    home,
    homeDisplay: toDisplay(home, userHome),
    agents: agentsAbsolute,
    agentsDisplay: toDisplay(agentsAbsolute, userHome),
    experts: join("experts"),
    mcpConfig: join("mcp.json"),
    models: join("models.json"),
    auth: join("auth.json"),
    sessions: join("sessions"),

    extensions: join("node_modules"),
     
    plugins: join("plugins"),
    fromEnv,
    ninsorAgentAgentDir: process.env.PI_CODING_AGENT_DIR ?? "",
    ninsorAgentAgentDirPinnedByUs: isNinsorAgentDirPinnedByUs(),
  };
}

export function registerAgentPathsIpc(): void {
  ipcMain.handle("agent:paths", () => describeAgentPaths());
}

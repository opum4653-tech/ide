/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import {
  FALLBACK_AGENT_HOME,
  FALLBACK_USER_AGENTS,
  agentsDisplayFrom,
  authDisplayFrom,
  expertsDisplayFrom,
  extensionInstallDisplayFrom,
  mcpConfigDisplayFrom,
  modelsDisplayFrom,
  pluginsDisplayFrom,
  resolveAgentPathsSnapshot,
  sessionsDisplayFrom,
  type AgentPathsSnapshot,
} from "./agentPaths";

export interface AgentPaths {
   
  home: string;

  agents: string;
  experts: string;
  mcpConfig: string;
  models: string;
  auth: string;
  sessions: string;
   
  extensions: string;
   
  plugins: string;
   
  fromEnv: boolean;

  ninsorAgentAgentDir: string;
   
  resolved: boolean;
}

function deriveFallback(home: string, resolved: boolean, fromEnv = false): AgentPaths {
  return {
    home,

    agents: FALLBACK_USER_AGENTS,
    experts: expertsDisplayFrom(home),
    mcpConfig: mcpConfigDisplayFrom(home),
    models: modelsDisplayFrom(home),
    auth: authDisplayFrom(home),
    sessions: sessionsDisplayFrom(home),
    extensions: extensionInstallDisplayFrom(home),
    plugins: pluginsDisplayFrom(home),
    fromEnv,
     
    ninsorAgentAgentDir: "",
    resolved,
  };
}

function fromSnapshot(snapshot: AgentPathsSnapshot): AgentPaths {
  const home = snapshot.homeDisplay;

  const agents = snapshot.agentsDisplay && snapshot.agentsDisplay.length > 0
    ? snapshot.agentsDisplay
    : (snapshot.agents.startsWith(home.replace(/^~/, ""))
        ? "~" + snapshot.agents.slice(home.replace(/^~/, "").length)
        : snapshot.agents);
  return {
    home,
    agents,
    experts: expertsDisplayFrom(home),
    mcpConfig: mcpConfigDisplayFrom(home),
    models: modelsDisplayFrom(home),
    auth: authDisplayFrom(home),
    sessions: sessionsDisplayFrom(home),
    extensions: extensionInstallDisplayFrom(home),
    plugins: pluginsDisplayFrom(home),
    fromEnv: snapshot.fromEnv,
    ninsorAgentAgentDir: snapshot.ninsorAgentAgentDir ?? "",
    resolved: true,
  };
}

export function useAgentPaths(): AgentPaths {
  const [paths, setPaths] = useState<AgentPaths>(() => deriveFallback(FALLBACK_AGENT_HOME, false));

  useEffect(() => {
    let alive = true;
    void (async () => {
      const snapshot = await resolveAgentPathsSnapshot();
      if (!alive) return;
      if (!snapshot) return;
      setPaths((previous) => (previous.home === snapshot.home && previous.resolved
        ? previous
        : fromSnapshot(snapshot)));
    })();
    return () => { alive = false; };
  }, []);

  return paths;
}

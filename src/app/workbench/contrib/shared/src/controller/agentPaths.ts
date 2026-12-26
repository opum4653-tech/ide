/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { product } from "@app/product";

export const FALLBACK_AGENT_HOME = `~/${product.dataFolderName}/agent`;

export const FALLBACK_USER_AGENTS = `~/${product.dataFolderName}/agents`;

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

  ninsorAgentAgentDir?: string;
   
  ninsorAgentAgentDirPinnedByUs?: boolean;
}

function joinDisplay(base: string, ...segments: string[]): string {
  return [base.replace(/\/+$/, ""), ...segments].join("/");
}

let cachedSnapshot: AgentPathsSnapshot | null = null;
let inflight: Promise<AgentPathsSnapshot | null> | null = null;

export function resetAgentPathsCacheForTests(): void {
  cachedSnapshot = null;
  inflight = null;
}

function isSnapshot(value: unknown): value is AgentPathsSnapshot {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.home === "string" && candidate.home.length > 0
    && typeof candidate.agents === "string"
    && typeof candidate.mcpConfig === "string";
}

function bridgeInvoke(): ((channel: string, args?: unknown) => Promise<unknown>) | null {
  const bridge = (globalThis as { api?: { invoke?: (channel: string, args?: unknown) => Promise<unknown> } }).api;
  return typeof bridge?.invoke === "function" ? bridge.invoke.bind(bridge) : null;
}

export async function resolveAgentPathsSnapshot(): Promise<AgentPathsSnapshot | null> {
  if (cachedSnapshot) return cachedSnapshot;
  if (inflight) return inflight;
  inflight = (async () => {
    const invoke = bridgeInvoke();
    if (!invoke) return null;
    try {
      const direct = await invoke("agent:paths");
      if (isSnapshot(direct)) {
        cachedSnapshot = direct;
        return cachedSnapshot;
      }
    } catch {
       
    }
    try {
      const configPath = await invoke("mcp:config-path");
      if (typeof configPath !== "string" || !configPath) return null;
       
      const cut = configPath.lastIndexOf("/");
      if (cut <= 0) return null;
      const home = configPath.slice(0, cut);

      cachedSnapshot = {
        home,
        homeDisplay: home,
        agents: `${home}/agents`,
        experts: `${home}/experts`,
        mcpConfig: `${home}/mcp.json`,
        models: `${home}/models.json`,
        auth: `${home}/auth.json`,
        sessions: `${home}/sessions`,
        extensions: `${home}/node_modules`,
        plugins: `${home}/plugins`,

        agentsDisplay: "",
        fromEnv: false,

        ninsorAgentAgentDir: "",
        ninsorAgentAgentDirPinnedByUs: false,
      };
      return cachedSnapshot;
    } catch {
      return null;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

export async function resolveAgentHomeAbsolute(): Promise<string | null> {
  return (await resolveAgentPathsSnapshot())?.home ?? null;
}

export async function resolveAgentHomeDisplay(): Promise<string> {
  const snapshot = await resolveAgentPathsSnapshot();
  return snapshot ? snapshot.homeDisplay : FALLBACK_AGENT_HOME;
}

export function agentPathDisplayFrom(agentHomeDisplay: string, ...segments: string[]): string {
  return joinDisplay(agentHomeDisplay, ...segments);
}

export function agentsDisplayFrom(home: string): string { return agentPathDisplayFrom(home, "agents"); }
export function expertsDisplayFrom(home: string): string { return agentPathDisplayFrom(home, "experts"); }
export function mcpConfigDisplayFrom(home: string): string { return agentPathDisplayFrom(home, "mcp.json"); }
export function modelsDisplayFrom(home: string): string { return agentPathDisplayFrom(home, "models.json"); }
export function authDisplayFrom(home: string): string { return agentPathDisplayFrom(home, "auth.json"); }
export function sessionsDisplayFrom(home: string): string { return agentPathDisplayFrom(home, "sessions"); }
 
export function extensionInstallDisplayFrom(home: string): string { return agentPathDisplayFrom(home, "node_modules"); }
 
export function pluginsDisplayFrom(home: string): string { return agentPathDisplayFrom(home, "plugins"); }

export const AGENTS_DISPLAY_FALLBACK = joinDisplay(FALLBACK_AGENT_HOME, "agents");
export const EXPERTS_DISPLAY_FALLBACK = joinDisplay(FALLBACK_AGENT_HOME, "experts");
export const MCP_CONFIG_DISPLAY_FALLBACK = joinDisplay(FALLBACK_AGENT_HOME, "mcp.json");
export const MODELS_DISPLAY_FALLBACK = joinDisplay(FALLBACK_AGENT_HOME, "models.json");
export const AUTH_DISPLAY_FALLBACK = joinDisplay(FALLBACK_AGENT_HOME, "auth.json");
export const SESSIONS_DISPLAY_FALLBACK = joinDisplay(FALLBACK_AGENT_HOME, "sessions");
export const EXTENSIONS_DISPLAY_FALLBACK = joinDisplay(FALLBACK_AGENT_HOME, "node_modules");
export const PLUGINS_DISPLAY_FALLBACK = joinDisplay(FALLBACK_AGENT_HOME, "plugins");

export const USER_AGENTS_DISPLAY_FALLBACK = FALLBACK_USER_AGENTS;

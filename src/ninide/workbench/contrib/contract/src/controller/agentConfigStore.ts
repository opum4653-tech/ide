/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { invoke, listen } from "@ninide/platform/electron-api";
import {
  DEFAULT_AGENT_RUNTIME_CONFIG,
  normalizeAgentRuntimeConfig,
  type AgentRuntimeConfig,
  type AgentRuntimeConfigPatch,
} from "./agentConfigTypes";

export * from "./agentConfigTypes";

let cachedConfig: AgentRuntimeConfig = DEFAULT_AGENT_RUNTIME_CONFIG;
let initialized = false;
let listenBound = false;
const subscribers = new Set<(config: AgentRuntimeConfig) => void>();

export function applyAgentConfigDomAttributes(cfg: AgentRuntimeConfig): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.chatTextSize = cfg.chatTextSize;
  document.documentElement.dataset.codeWordWrap = cfg.codeBlockWordWrap ? "true" : "false";
  document.documentElement.dataset.themedDiff = cfg.themedDiffBackgrounds ? "true" : "false";
}

function publishConfig(next: AgentRuntimeConfig): void {
  const prevRunMode = cachedConfig.runMode;
  cachedConfig = next;
  initialized = true;
  applyAgentConfigDomAttributes(next);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("ninide:agent-runtime-config-changed", { detail: next }));
    if (prevRunMode !== next.runMode) {
      const scope = next.runMode === "full_access" ? "full_access" : "ask";
      window.dispatchEvent(new CustomEvent("ninide:execution-scope-changed", { detail: { scope } }));
    }
  }
  for (const listener of subscribers) listener(next);
}

function ensureConfigListener(): void {
  if (listenBound || typeof window === "undefined") return;
  listenBound = true;
  void listen<AgentRuntimeConfig>("ninide://agent-runtime-config-changed", (ev) => {
    if (ev?.payload) {
      publishConfig(normalizeAgentRuntimeConfig(ev.payload, cachedConfig));
    }
  }).catch(() => undefined);
}

export function getCachedAgentRuntimeConfig(): AgentRuntimeConfig {
  return cachedConfig;
}

export async function agentRuntimeConfigGet(): Promise<AgentRuntimeConfig> {
  ensureConfigListener();
  try {
    const raw = await invoke<AgentRuntimeConfig>("agent:runtime-config-get");
    const next = normalizeAgentRuntimeConfig(raw, DEFAULT_AGENT_RUNTIME_CONFIG);
    publishConfig(next);
    return next;
  } catch {
    try {
      const raw = await invoke<AgentRuntimeConfig>("ninide:channel", {
        channel: "permission",
        command: "getRuntimeConfig",
      });
      const next = normalizeAgentRuntimeConfig(raw, DEFAULT_AGENT_RUNTIME_CONFIG);
      publishConfig(next);
      return next;
    } catch {
      applyAgentConfigDomAttributes(cachedConfig);
      return cachedConfig;
    }
  }
}

export async function agentRuntimeConfigUpdate(
  patch: AgentRuntimeConfigPatch,
): Promise<AgentRuntimeConfig> {
  ensureConfigListener();
  const optimistic = normalizeAgentRuntimeConfig(
    {
      ...patch,
      allowlists: patch.allowlists
        ? { ...cachedConfig.allowlists, ...patch.allowlists }
        : cachedConfig.allowlists,
    },
    cachedConfig,
  );
  publishConfig(optimistic);
  try {
    const raw = await invoke<AgentRuntimeConfig>("agent:runtime-config-update", patch);
    const saved = normalizeAgentRuntimeConfig(raw, optimistic);
    publishConfig(saved);
    return saved;
  } catch {
    try {
      const raw = await invoke<AgentRuntimeConfig>("ninide:channel", {
        channel: "permission",
        command: "updateRuntimeConfig",
        arg: patch,
      });
      const saved = normalizeAgentRuntimeConfig(raw, optimistic);
      publishConfig(saved);
      return saved;
    } catch {
      return optimistic;
    }
  }
}

export function useAgentRuntimeConfig(): AgentRuntimeConfig {
  const [config, setConfig] = useState<AgentRuntimeConfig>(cachedConfig);

  useEffect(() => {
    ensureConfigListener();
    subscribers.add(setConfig);
    if (!initialized) {
      void agentRuntimeConfigGet();
    } else {
      setConfig(cachedConfig);
    }
    return () => {
      subscribers.delete(setConfig);
    };
  }, []);

  return config;
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join } from "node:path";
import { agentHome, openStorageSync, SettingsStore } from "@app/storage";
import {
  DEFAULT_AGENT_RUNTIME_CONFIG,
  normalizeAgentRuntimeConfig,
  type AgentRuntimeConfig,
  type AgentRuntimeConfigPatch,
} from "../../../../../src/app/platform/agent/common/runtimeConfig";
import { getExecutionScope, setExecutionScope } from "../../../../../src/app/code/electronMain/host/core/executionScope";

export type { AgentRuntimeConfig, AgentRuntimeConfigPatch };

const RUNTIME_CONFIG_KEY = "agent.runtimeConfig";
const RUNTIME_CONFIG_APP_VERSION = "app-agent-runtime-config";

let cachedStore: SettingsStore | null = null;
let cachedDriver: { close?: () => void } | null = null;
let cachedConfig: AgentRuntimeConfig | null = null;
let testDbPath: string | null = null;
const listeners = new Set<(config: AgentRuntimeConfig) => void>();

function getStore(): SettingsStore | null {
  if (cachedStore) return cachedStore;
  try {
    const opened = openStorageSync({
      filePath: testDbPath ?? join(agentHome(), "app-settings.sqlite"),
      appVersion: RUNTIME_CONFIG_APP_VERSION,
    });
    cachedDriver = opened.driver as unknown as { close?: () => void };
    cachedStore = new SettingsStore({ driver: opened.driver });
    return cachedStore;
  } catch {
    return null;
  }
}

export function resetAgentRuntimeConfigCacheForTest(dbPath?: string | null): void {
  try {
    cachedDriver?.close?.();
  } catch {
    // ignore close error in test reset
  }
  cachedDriver = null;
  cachedStore = null;
  cachedConfig = null;
  if (dbPath !== undefined) testDbPath = dbPath;
}

export function getAgentRuntimeConfig(): AgentRuntimeConfig {
  if (cachedConfig) return cachedConfig;
  const legacyScope = getExecutionScope();
  try {
    const raw = getStore()?.get("agent", RUNTIME_CONFIG_KEY)?.value;
    if (raw) {
      const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
      cachedConfig = normalizeAgentRuntimeConfig(parsed, {
        ...DEFAULT_AGENT_RUNTIME_CONFIG,
        runMode: legacyScope === "full_access" ? "full_access" : DEFAULT_AGENT_RUNTIME_CONFIG.runMode,
      });
      return cachedConfig;
    }
  } catch {
    // Fall back to default runtime configuration when SQLite storage is unavailable.
  }
  cachedConfig = {
    ...DEFAULT_AGENT_RUNTIME_CONFIG,
    runMode: legacyScope === "full_access" ? "full_access" : DEFAULT_AGENT_RUNTIME_CONFIG.runMode,
  };
  return cachedConfig;
}

export function updateAgentRuntimeConfig(patch: AgentRuntimeConfigPatch): AgentRuntimeConfig {
  const current = getAgentRuntimeConfig();
  const next = normalizeAgentRuntimeConfig(
    {
      ...patch,
      allowlists: patch.allowlists
        ? { ...current.allowlists, ...patch.allowlists }
        : current.allowlists,
    },
    current,
  );
  cachedConfig = next;
  if (patch.runMode !== undefined) {
    setExecutionScope(next.runMode === "full_access" ? "full_access" : "ask");
  }
  try {
    getStore()?.set("agent", RUNTIME_CONFIG_KEY, JSON.stringify(next));
  } catch {
    // Keep live config active in memory even if disk write fails.
  }
  for (const listener of listeners) {
    try {
      listener(next);
    } catch {
      /* ignore listener errors */
    }
  }
  return next;
}

export function syncRunModeFromExecutionScope(scope: "full_access" | "ask"): AgentRuntimeConfig {
  const current = getAgentRuntimeConfig();
  const targetMode =
    scope === "full_access"
      ? "full_access"
      : current.runMode === "full_access"
        ? "ask"
        : current.runMode;
  if (targetMode === current.runMode) return current;
  return updateAgentRuntimeConfig({ runMode: targetMode });
}

export function onAgentRuntimeConfigChange(listener: (config: AgentRuntimeConfig) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

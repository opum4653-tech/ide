/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  parseAgentAbortArgs,
  parseAgentEventLogQuery,
  parseAgentInitArgs,
  parseAgentNewSessionArgs,
  parseAgentPromptArgs,
  parseAgentSetModelArgs,
  parseDeepSeekCordisInvokeRequest,
  parseOptionalBoolean,
  parseOptionalString,
  parseRequiredBoolean,
  parseRequiredString,
  type AgentBridgeApi,
  type AgentBridgeTransport,
  type AgentInitResult,
  type AgentSessionResult,
} from "@app/platformAgent/common";

export function createAgentBridge(transport: AgentBridgeTransport): AgentBridgeApi {
  const { invoke, listen } = transport;

  return {
    init: (cwd, options) =>
      invoke<AgentInitResult>("agent:init", parseAgentInitArgs(cwd, options)),
    dispose: () => invoke<{ ok: boolean }>("agent:dispose"),
    newSession: (cwd, modelId, options) =>
      invoke<AgentSessionResult>(
        "agent:new-session",
        parseAgentNewSessionArgs(cwd, modelId, options),
      ),
    prompt: (text, sessionId, options) =>
      invoke<void>("agent:prompt", parseAgentPromptArgs(text, sessionId, options)),
    steer: (text, sessionId, options) =>
      invoke<void>("agent:steer", parseAgentPromptArgs(text, sessionId, options)),
    followUp: (text, sessionId, options) =>
      invoke<void>("agent:follow-up", parseAgentPromptArgs(text, sessionId, options)),
    abort: (sessionId, options) => {
      const payload = parseAgentAbortArgs(sessionId, options);
      return payload === undefined
        ? invoke<void>("agent:abort")
        : invoke<void>("agent:abort", payload);
    },
    currentModel: () => invoke("agent:current-model"),
    setModel: (modelId, sessionId, options) =>
      invoke<void>("agent:set-model", parseAgentSetModelArgs(modelId, sessionId, options)),
    listPlugins: () => invoke("agent:plugin-list"),
    toolsList: () => invoke("agent:tools-list"),
    pluginInventory: () => invoke("agent:plugin-inventory"),
    pluginSnapshot: () => invoke("agent:plugin-snapshot"),
    pluginReadiness: () => invoke("agent:plugin-readiness"),
    deepSeekCordisSnapshot: () => invoke("agent:deepseek-cordis-snapshot"),
    deepSeekNinsorDescribe: () => invoke("agent:deepseek-pi-describe"),
    listPresets: (cwd) => invoke("agent:presets-list", parseOptionalString(cwd, "cwd")),
    currentPreset: () => invoke("agent:preset-current"),
    selectPreset: (id) => invoke("agent:preset-select", { id: parseRequiredString(id, "id") }),
    savePresetDefault: (id) => {
      const parsedId = parseOptionalString(id, "id");
      return invoke("agent:preset-default-save", parsedId === undefined ? undefined : { id: parsedId });
    },
    deepSeekCordisInvoke: (request) =>
      invoke("agent:deepseek-cordis-invoke", parseDeepSeekCordisInvokeRequest(request)),
    pluginEvents: () => invoke("agent:plugin-events"),
    eventLog: (query) => invoke("agent:event-log", parseAgentEventLogQuery(query)),
    setPluginEnabled: (id, enabled) =>
      invoke("agent:plugin-enable", {
        id: parseRequiredString(id, "id"),
        enabled: parseRequiredBoolean(enabled, "enabled"),
      }),
    reloadPlugin: (id) => invoke("agent:plugin-reload", { id: parseRequiredString(id, "id") }),
    updatePluginConfig: (id, config) =>
      invoke("agent:plugin-config", { id: parseRequiredString(id, "id"), config }),
    getStoredPluginState: () => invoke("agent:plugin-state-get"),
    resetPluginState: (id) =>
      invoke("agent:plugin-state-reset", { id: parseRequiredString(id, "id") }),
    profilePackages: () => invoke("agent:profile-packages"),
    installProfilePackage: (source) =>
      invoke("agent:profile-install", { source: parseRequiredString(source, "source") }),
    installDefaultNinsorPackages: (options) => {
      const force = parseOptionalBoolean(options?.force, "force");
      return invoke("agent:profile-install-default-pi", force === undefined ? {} : { force });
    },
    removeProfilePackage: (name) =>
      invoke("agent:profile-remove", { name: parseRequiredString(name, "name") }),
    rendererPluginEntries: () => invoke("agent:renderer-plugin-entries"),
    brainGoalStatus: (threadId) =>
      invoke("agent:brain-goal-status", threadId ? { threadId: parseRequiredString(threadId, "threadId") } : {}),
    brainGoalCreate: (objective, options) =>
      invoke("agent:brain-goal-create", {
        objective: parseRequiredString(objective, "objective"),
        ...(options?.threadId ? { threadId: parseRequiredString(options.threadId, "threadId") } : {}),
        ...(options?.maxRuns !== undefined ? { maxRuns: options.maxRuns } : {}),
      }),
    brainGoalPause: (options) =>
      invoke("agent:brain-goal-pause", {
        ...(options?.threadId ? { threadId: parseRequiredString(options.threadId, "threadId") } : {}),
        ...(options?.reason ? { reason: parseRequiredString(options.reason, "reason") } : {}),
      }),
    brainGoalResume: (options) =>
      invoke("agent:brain-goal-resume", {
        ...(options?.threadId ? { threadId: parseRequiredString(options.threadId, "threadId") } : {}),
        ...(options?.maxRuns !== undefined ? { maxRuns: options.maxRuns } : {}),
      }),
    brainGoalClear: (threadId) =>
      invoke("agent:brain-goal-clear", threadId ? { threadId: parseRequiredString(threadId, "threadId") } : {}),
    brainOmProgress: (threadId) =>
      invoke("agent:brain-om-progress", threadId ? { threadId: parseRequiredString(threadId, "threadId") } : {}),
    brainListWorkflows: (threadId) =>
      invoke("agent:brain-workflows", threadId ? { threadId: parseRequiredString(threadId, "threadId") } : {}),
    brainListBranches: (parentThreadId) =>
      invoke("agent:brain-branches", { parentThreadId: parseRequiredString(parentThreadId, "parentThreadId") }),
    brainSendSignal: (signal) =>
      invoke("agent:brain-signal", {
        threadId: parseRequiredString(signal.threadId, "threadId"),
        category: parseRequiredString(signal.category, "category"),
        contents: parseRequiredString(signal.contents, "contents"),
        ...(signal.cacheKey ? { cacheKey: signal.cacheKey } : {}),
        ...(signal.transient !== undefined ? { transient: signal.transient } : {}),
      }),
    brainListScores: (query) => invoke("agent:brain-scores", query ?? {}),
    slotSnapshot: () => invoke("agent:slot-snapshot"),
    slotList: () => invoke("agent:slot-list"),
    slotSelect: (providerId, reason) =>
      invoke("agent:slot-select", {
        providerId: providerId === null ? null : parseRequiredString(providerId, "providerId"),
        ...(reason !== undefined ? { reason: parseRequiredString(reason, "reason") } : {}),
      }),
    slotInit: (cwd) =>
      invoke("agent:slot-init", cwd ? { cwd: parseRequiredString(cwd, "cwd") } : {}),
    slotPrompt: (request) => invoke("agent:slot-prompt", request),
    onSlotEvent: (handler) => listen("app://agent-slot-event", handler),
    onEvent: (handler) => listen("pi://event", handler),
    onAgentEvent: (handler) => listen("app://agent-event", handler),
    onPluginEvent: (handler) => listen("app://plugin-event", handler),
    onNinsorTelemetryEvent: (handler) => listen("pi://telemetry", handler),
  } satisfies AgentBridgeApi;
}

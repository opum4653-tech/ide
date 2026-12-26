/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type {
  BrainGoalView,
  BrainOmProgress,
  BrainSignalEnvelope,
  BrainWorkflowSummary,
} from "./brainTypes";

export const AGENT_BRIDGE_INVOKE_CHANNELS = [
  "agent:abort",
  "agent:current-model",
  "agent:deepseek-cordis-invoke",
  "agent:deepseek-cordis-snapshot",
  "agent:deepseek-pi-describe",
  "agent:dispose",
  "agent:event-log",
  "agent:follow-up",
  "agent:init",
  "agent:new-session",
  "agent:plugin-config",
  "agent:plugin-enable",
  "agent:plugin-events",
  "agent:plugin-inventory",
  "agent:plugin-list",
  "agent:plugin-readiness",
  "agent:plugin-reload",
  "agent:plugin-snapshot",
  "agent:plugin-state-get",
  "agent:plugin-state-reset",
  "agent:preset-current",
  "agent:preset-default-save",
  "agent:preset-select",
  "agent:presets-list",
  "agent:profile-install",
  "agent:profile-install-default-pi",
  "agent:profile-packages",
  "agent:profile-remove",
  "agent:prompt",
  "agent:set-model",
  "agent:steer",
  "agent:tools-list",
  "agent:renderer-plugin-entries",
  "agent:brain-goal-status",
  "agent:brain-goal-create",
  "agent:brain-goal-pause",
  "agent:brain-goal-resume",
  "agent:brain-goal-clear",
  "agent:brain-om-progress",
  "agent:brain-workflows",
  "agent:brain-branches",
  "agent:brain-signal",
  "agent:brain-scores",
  "agent:slot-snapshot",
  "agent:slot-list",
  "agent:slot-select",
  "agent:slot-init",
  "agent:slot-prompt",
] as const;

export const AGENT_BRIDGE_EVENT_CHANNELS = [
  "app://agent-event",
  "app://agent-slot-event",
  "app://plugin-event",
  "pi://event",
  "pi://telemetry",
] as const;

export type AgentBridgeInvokeChannel = (typeof AGENT_BRIDGE_INVOKE_CHANNELS)[number];
export type AgentBridgeEventChannel = (typeof AGENT_BRIDGE_EVENT_CHANNELS)[number];
export type AgentTraceOptions = { traceId?: string };
export type AgentPromptOptions = AgentTraceOptions & { autoMode?: boolean };
export type AgentBridgeUnlisten = () => void;

export interface AgentAuthStatus {
  ready: boolean;
  hasAuthFile: boolean;
  reason?: string;
  providers: string[];
}

export interface AgentInitResult {
  ok: boolean;
  cwd?: string | null;
  auth: AgentAuthStatus;
  agentVersion?: string;
  defaultModelId?: string;
  noAgentActive?: boolean;
  providerId?: string | null;
  providerName?: string;
}

export interface AgentSessionResult {
  sessionId?: string;
}

export interface AgentBridgeTransport {
  invoke: <T = unknown>(channel: AgentBridgeInvokeChannel, args?: unknown) => Promise<T>;
  listen: (
    channel: AgentBridgeEventChannel,
    handler: (payload: unknown) => void,
  ) => AgentBridgeUnlisten;
}

export interface AgentBridgeApi {
  init(cwd?: string, options?: AgentTraceOptions): Promise<AgentInitResult>;
  dispose(): Promise<{ ok: boolean }>;
  newSession(
    cwd?: string,
    modelId?: string,
    options?: AgentTraceOptions,
  ): Promise<AgentSessionResult>;
  prompt(text: string, sessionId?: string, options?: AgentPromptOptions): Promise<void>;
  steer(text: string, sessionId?: string, options?: AgentTraceOptions): Promise<void>;
  followUp(text: string, sessionId?: string, options?: AgentTraceOptions): Promise<void>;
  abort(sessionId?: string, options?: AgentTraceOptions): Promise<void>;
  currentModel(): Promise<unknown>;
  setModel(modelId: string, sessionId?: string, options?: AgentTraceOptions): Promise<void>;
  listPlugins(): Promise<unknown>;
  toolsList(): Promise<unknown>;
  pluginInventory(): Promise<unknown>;
  pluginSnapshot(): Promise<unknown>;
  pluginReadiness(): Promise<unknown>;
  deepSeekCordisSnapshot(): Promise<unknown>;
  deepSeekNinsorDescribe(): Promise<unknown>;
  listPresets(cwd?: string): Promise<unknown>;
  currentPreset(): Promise<unknown>;
  selectPreset(id: string): Promise<unknown>;
  savePresetDefault(id?: string): Promise<unknown>;
  deepSeekCordisInvoke(request: {
    service: string;
    method: string;
    args?: readonly unknown[] | Record<string, unknown>;
    parameters?: readonly string[];
  }): Promise<unknown>;
  pluginEvents(): Promise<unknown>;
  eventLog(query?: {
    sessionId?: string;
    sinceSequence?: number;
    limit?: number;
  }): Promise<unknown>;
  setPluginEnabled(id: string, enabled: boolean): Promise<unknown>;
  reloadPlugin(id: string): Promise<unknown>;
  updatePluginConfig(id: string, config: unknown): Promise<unknown>;
  getStoredPluginState(): Promise<unknown>;
  resetPluginState(id: string): Promise<unknown>;
  profilePackages(): Promise<unknown>;
  installProfilePackage(source: string): Promise<unknown>;
  installDefaultNinsorPackages(options?: { force?: boolean }): Promise<unknown>;
  removeProfilePackage(name: string): Promise<unknown>;
  rendererPluginEntries(): Promise<unknown>;
  brainGoalStatus?(threadId?: string): Promise<BrainGoalView | null>;
  brainGoalCreate?(objective: string, options?: { threadId?: string; maxRuns?: number }): Promise<BrainGoalView>;
  brainGoalPause?(options?: { threadId?: string; reason?: string }): Promise<BrainGoalView | null>;
  brainGoalResume?(options?: { threadId?: string; maxRuns?: number }): Promise<BrainGoalView | null>;
  brainGoalClear?(threadId?: string): Promise<{ cleared: boolean }>;
  brainOmProgress?(threadId?: string): Promise<BrainOmProgress | null>;
  brainListWorkflows?(threadId?: string): Promise<BrainWorkflowSummary[]>;
  brainListBranches?(parentThreadId: string): Promise<unknown[]>;
  brainSendSignal?(signal: BrainSignalEnvelope): Promise<unknown>;
  brainListScores?(query?: { scorerId?: string; sessionId?: string; limit?: number }): Promise<unknown[]>;
  slotSnapshot?(): Promise<import("./agentSlot").AgentSlotSnapshot>;
  slotList?(): Promise<readonly import("./agentSlot").AgentProviderDescriptor[]>;
  slotSelect?(providerId: string | null, reason?: string): Promise<import("./agentSlot").AgentSlotSnapshot>;
  slotInit?(cwd?: string): Promise<import("./agentSlot").AgentInitOutcome>;
  slotPrompt?(request: import("./agentSlot").AgentPromptRequest): Promise<import("./agentSlot").AgentPromptResult>;
  onSlotEvent?(handler: (event: unknown) => void): AgentBridgeUnlisten;
  onEvent(handler: (event: unknown) => void): AgentBridgeUnlisten;
  onAgentEvent(handler: (event: unknown) => void): AgentBridgeUnlisten;
  onPluginEvent(handler: (event: unknown) => void): AgentBridgeUnlisten;
  onNinsorTelemetryEvent(handler: (event: unknown) => void): AgentBridgeUnlisten;
}

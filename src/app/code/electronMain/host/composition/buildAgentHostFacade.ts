/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentSession } from "@earendil-works/pi-coding-agent";
import type { StoredSessionAttachment } from "../../session/sessionAttachments";
import type {
  AgentModelRef,
  AgentModelRuntimeInfo,
  AgentPresetInfo,
  AgentSessionInfo,
  AgentSessionStats,
  BindTenantResult,
  CompactionSettings,
  CommandInfo,
  DeleteSessionResult,
  ForkSessionResult,
  InspirationParams,
  InspirationResult,
  KillTaskResult,
  ListRunningTasksResult,
  McpAuthorizationResult,
  McpCapabilityGovernance,
  McpServerStatus,
  ModelConfig,
  ModelId,
  ModelMutationResult,
  MutationAck,
  PluginEntry,
  PluginEventRecord,
  PluginInventoryEntry,
  PluginReadinessInfo,
  PluginSnapshot,
  ProfileBundleInstallResult,
  ProfilePackageEntry,
  PromptDispatchResult,
  ProviderConfig,
  ProviderId,
  ProviderMutationResult,
  QueueItem,
  RemoteContribution,
  RemoteDispatchResult,
  RenameSessionResult,
  ResourceInventory,
  RewindSessionResult,
  SessionAttachmentReadResultUnion,
  SessionFileResult,
  SessionId,
  SessionListResult,
  SessionReadEntriesResult,
  SessionTreeNode,
  SessionUsageInfo,
  SetAllArchivedResult,
  SetSessionFlagResult,
  SkillInfo,
  SubagentChildren,
  SubagentHistoryResult,
  SubagentInterruptResult,
  SubagentPromptResult,
  ThinkingLevel,
  ToolEntry,
  TraceId,
  UiRequestResolveResult,
  UpsertExpertResult,
  DeepSeekCordisSnapshotInfo,
  DeepSeekNinsorBridgeDescription,
  RendererPluginBootGraph,
  RendererPluginEntry,
  WorkspaceInfo,
} from "./agentHostTypes";
import type { AgentSessionEvent, ModelRuntime, ExtensionFactory, DefaultResourceLoader, ToolDefinition } from "@earendil-works/pi-coding-agent";
import type { Context } from "@app/cordis";
import type { Model } from "@earendil-works/pi-ai";
import type { SessionEventRecord } from "../../session/sessionEventLog";

export interface AgentHostFacade {
   
  getContext: () => { get: (name: string) => any } | null;
  init: (opts?: { cwd?: string; sessionPath?: string; force?: boolean; traceId?: TraceId; sessionId?: SessionId }) => Promise<void>;
  waitUntilReady: () => Promise<void>;
  dispose: () => Promise<void>;

  getSession: (sessionId?: string) => { sessionId: SessionId } | null;
  getSessionCwd: (sessionId?: string) => string;
  getModel: () => AgentModelRef | null;
  getModelRuntime: () => ModelRuntime | null;
  getCwd: () => string;

  onEvent: (handler: (event: AgentSessionEvent) => void) => () => void;
  onPluginEvent: (handler: (event: SessionEventRecord & { eventVersion: 1 }) => void) => () => void;

  pluginEventLogCursor: (query?: { sessionId?: string }) => Promise<unknown>;
  reloadNinsorExtensions: () => Promise<unknown>;

  prompt: (text: string, options?: { traceId?: TraceId; sessionId?: SessionId; signal?: AbortSignal }) => Promise<PromptDispatchResult>;
  promptContent: (
    content: ReadonlyArray<
      | { type: "text"; text: string }
      | { type: "image"; mediaType: string; data: string; name?: string }
      | { type: "file"; mediaType: string; data: string; name?: string }
    >,
    mode?: "queue" | "steer",
    options?: { sessionId?: SessionId },
  ) => Promise<PromptDispatchResult>;
  steer: (text: string, options?: { traceId?: TraceId; sessionId?: SessionId; signal?: AbortSignal }) => Promise<PromptDispatchResult>;
  followUp: (text: string, options?: { traceId?: TraceId; sessionId?: SessionId; signal?: AbortSignal }) => Promise<PromptDispatchResult>;
  abort: (options?: { traceId?: TraceId; sessionId?: SessionId }) => Promise<MutationAck>;
  updateSessionQueue: (sessionId: SessionId, itemId: string, action: unknown, options?: { traceId?: TraceId }) => Promise<MutationAck>;
  readSessionAttachment: (sessionId: SessionId, attachmentId: string, options?: { traceId?: TraceId }) => Promise<StoredSessionAttachment>;

  setModel: (modelId: ModelId, options?: { traceId?: TraceId; sessionId?: SessionId }) => Promise<MutationAck>;
  setThinkingLevel: (level: ThinkingLevel, options?: { traceId?: TraceId; sessionId?: SessionId }) => Promise<MutationAck>;
  getAvailableThinkingLevels: (sessionId?: string) => ReadonlyArray<ThinkingLevel>;
  getSessionStats: (sessionId?: string) => AgentSessionStats;
  getCompactionSettings: (sessionId?: string) => CompactionSettings;

  compact: (customInstructions?: string, sessionId?: string) => Promise<MutationAck>;
  setAutoCompaction: (enabled: boolean, sessionId?: string) => void;
  setAutoRetry: (enabled: boolean, sessionId?: string) => void;
  abortRetry: (sessionId?: string) => void;
  abortBash: (sessionId?: string) => void;
  setSteeringMode: (mode: "all" | "one-at-a-time", sessionId?: string) => void;
  setFollowUpMode: (mode: "all" | "one-at-a-time", sessionId?: string) => void;
  forkSession: (entryId: string, sessionId?: string) => Promise<ForkSessionResult>;
  getSessionTree: (sessionId?: string) => ReadonlyArray<SessionTreeNode>;

  listAgentPresets: (cwd?: string | null) => ReadonlyArray<AgentPresetInfo>;
  currentAgentPreset: () => string | null;
  selectAgentPreset: (presetId: string) => Promise<MutationAck>;
  authStatus: () => {
    authenticated: boolean;
    method: "api-key" | "session" | "none";
    error?: string;
  };
  providerCatalog: () => Promise<{ providers: readonly ProviderConfig[]; models: readonly ModelConfig[]; policy?: unknown }>;
  getModelGovernancePolicy: () => Promise<unknown>;
  syncServerModelsCatalog: () => Promise<unknown>;
  saveProvider: (provider: ProviderConfig, id?: ProviderId) => Promise<ProviderMutationResult>;
  saveModel: (model: ModelConfig, providerId?: ProviderId) => Promise<ModelMutationResult>;
  toggleModelVisibility: (providerId: ProviderId, modelId: ModelId, enabled: boolean) => Promise<void>;
  deleteProvider: (providerId: ProviderId) => Promise<ProviderMutationResult>;
  deleteModel: (providerId: ProviderId, modelId: ModelId) => Promise<ModelMutationResult>;

  listPlugins: () => Promise<ReadonlyArray<PluginEntry>>;
  listTools: () => ReadonlyArray<ToolEntry>;
  pluginInventory: () => Promise<ReadonlyArray<PluginInventoryEntry>>;
  pluginSnapshot: () => PluginSnapshot;
  pluginEvents: (query?: { sessionId?: string; sinceSequence?: number; limit?: number }) => Promise<ReadonlyArray<PluginEventRecord>>;
  setPluginEnabled: (id: string, enabled: boolean) => Promise<MutationAck>;
  reloadPlugin: (id: string) => Promise<MutationAck>;
   
  updateExtensionPolicy: (policy: { allowlistPackageNames?: readonly string[]; denylistPackageNames?: readonly string[] }) => Promise<{ ok: true; policy: { allowlistPackageNames: string[]; denylistPackageNames: string[] } }>;
  reloadNinsorRuntime: (reason?: string) => Promise<MutationAck>;
  updatePluginConfig: (id: string, config: unknown) => Promise<MutationAck>;
  getStoredPluginState: (id?: string) => unknown;
  resetPluginState: (id: string) => Promise<MutationAck>;
  getToolRegistry: () => { registerTool: (tool: ToolDefinition) => () => void; list: () => ToolDefinition[] } | null;

  profilePackages: () => Promise<ReadonlyArray<ProfilePackageEntry>>;
  installDefaultNinsorPackages: (options?: { force?: boolean }) => Promise<MutationAck>;
  installProfileBundle: (spec: string) => Promise<ProfileBundleInstallResult>;
  removeProfileBundle: (name: string) => Promise<MutationAck>;
  listRendererPluginEntries: () => Promise<ReadonlyArray<RendererPluginEntry>>;
  rendererPluginBootGraph: () => RendererPluginBootGraph;
  resolveRendererPluginModule: (id: string) => Promise<{ id: string; moduleUrl: string } | null>;
  listProfileRemoteContributions: () => ReadonlyArray<RemoteContribution>;
  ensureTypertReady: () => Promise<MutationAck>;

  newSession: (cwd: string, modelId?: ModelId, options?: { traceId?: TraceId; sessionId?: SessionId }) => Promise<{ ok: true; sessionId: SessionId } | { ok: false; error: string }>;
  ensureNewSession: (cwd: string, modelId?: ModelId, options?: { traceId?: TraceId }) => Promise<{ ok: true; sessionId: SessionId } | { ok: false; error: string }>;
  extensionsBound: () => Promise<void> | null;
  loadSession: (cwdOrSessionId: string, sessionIdOrCwd?: string, options?: { traceId?: TraceId; sessionId?: SessionId }) => Promise<MutationAck>;
  sessionInfo: (sessionId: SessionId) => Promise<AgentSessionInfo | null>;
  sessionUsage: (sessionId: SessionId) => Promise<SessionUsageInfo | null>;
  readSessionEntries: (sessionId: SessionId) => Promise<SessionReadEntriesResult>;
  sessionFile: (sessionId: SessionId) => Promise<SessionFileResult>;
  rewindSession: (sessionId: SessionId, messageId: number | string, mode?: string) => Promise<RewindSessionResult>;
  restoreSingleFile: (
    sessionId: string,
    filePath: string,
    options?: { cwd?: string; toolCallIds?: readonly string[] },
  ) => Promise<{ ok: boolean; restored: boolean; deleted: boolean; path?: string }>;
  acceptFiles: (
    sessionId: string,
    filePath?: string,
    options?: {
      cwd?: string;
      toolCallIds?: readonly string[];
      files?: ReadonlyArray<{ filePath: string; toolCallIds?: readonly string[] }>;
    },
  ) => Promise<{ ok: boolean; cleared: number }>;
  listFileDecisions: (
    sessionId: string,
    cwd?: string,
  ) => Promise<{
    decisions: Array<{ path: string; action: "keep" | "undo"; toolCallIds: string[]; decidedAt: number }>;
    snapshotPaths: string[];
  }>;
  renameSession: (sessionId: SessionId, name: string, cwd?: string) => Promise<RenameSessionResult>;
  deleteSession: (sessionId: SessionId, cwd?: string) => Promise<DeleteSessionResult>;
  setSessionPinned: (sessionId: SessionId, pinned: boolean) => Promise<SetSessionFlagResult>;
  setSessionArchived: (sessionId: SessionId, archived: boolean) => Promise<SetSessionFlagResult>;
  setAllArchived: (archived: boolean, options?: { workspaceId?: string }) => Promise<SetAllArchivedResult>;
  setSessionExpert: (sessionId: SessionId, expertId: string | { expertId: string; expertName: string; avatarLocal?: string | null } | null) => Promise<UpsertExpertResult>;
  clearSessionMetadata: (sessionId?: SessionId) => Promise<MutationAck>;

  reloadMcp: () => Promise<MutationAck>;
  authorizeMcp: (serverName: string, allow?: boolean) => Promise<McpAuthorizationResult>;
  cancelMcpAuthorization: (serverName: string) => Promise<McpAuthorizationResult>;
  mcpStatus: () => ReadonlyArray<McpServerStatus>;
  mcpCapabilityGovernance: () => McpCapabilityGovernance;
  resolveUiRequest: (requestId: string, value: unknown) => UiRequestResolveResult;

  listSessions: (cwd?: string) => Promise<SessionListResult>;
  listWorkspaces: () => Promise<ReadonlyArray<WorkspaceInfo>>;
  createWorkspace: (name: string, title?: string) => Promise<MutationAck & { workspaceId?: string }>;
  renameWorkspace: (id: string, name: string) => Promise<MutationAck>;
  deleteWorkspace: (id: string) => Promise<MutationAck>;
  insertWorkspaceBefore: (workspaceId: string, beforeWorkspaceId?: string) => Promise<MutationAck>;
  insertWorkspaceSessionBefore: (workspaceId: string, sessionId: SessionId, beforeSessionId?: SessionId) => Promise<MutationAck>;
  archiveWorkspaceSession: (sessionId: SessionId, archived?: boolean) => Promise<MutationAck>;

  registerRemote: (contribution: unknown) => MutationAck;
  unregisterRemote: (packageName: unknown) => MutationAck;
  invokeRemote: (request: unknown) => Promise<RemoteDispatchResult>;
  deepSeekCordisSnapshot: () => DeepSeekCordisSnapshotInfo;
  deepSeekNinsorBridgeDescription: () => DeepSeekNinsorBridgeDescription;
  invokeDeepSeekCordis: (invocation: unknown) => Promise<RemoteDispatchResult>;
  invokeConnection: (method: string, payload: unknown, request?: unknown) => Promise<RemoteDispatchResult>;

  sessionBaselines: () => unknown;
  sessionProjectionBaseline: (sessionId: SessionId) => unknown;
  listCommands: () => ReadonlyArray<CommandInfo>;
  listSkills: (cwd?: string | null) => Promise<ReadonlyArray<SkillInfo>>;
  resourceInventory: () => ResourceInventory;
  pluginReadiness: () => PluginReadinessInfo;
  listRunningTasks: () => ListRunningTasksResult;
  listSubagentChildren: (parentSessionId: SessionId) => Promise<SubagentChildren>;
  listSessionJobs: (sessionId: SessionId) => ReadonlyArray<{
    id: string;
    kind: string;
    description: string;
    status: "running" | "completed" | "failed";
    startedAt: number;
  }>;
  subagentHistory: (parentSessionId: SessionId, childSessionId: string, mode?: "one-shot" | "continuable", beforeSeq?: number, maxMessages?: number) => Promise<SubagentHistoryResult>;
  promptSubagent: (parentSessionId: SessionId, childSessionId: string, content: unknown) => Promise<SubagentPromptResult>;
  interruptSubagent: (subagentId: string, childSessionId?: string) => Promise<SubagentInterruptResult>;
  killTask: (taskId: string) => Promise<KillTaskResult>;

  inspirationGenerate: (params: InspirationParams) => Promise<InspirationResult>;
  getHarnessSessionCursors: () => unknown;
  setHarnessSessionCursors: (cursors: unknown) => void;
  getHarnessResumeToken: () => unknown;
  setHarnessResumeToken: (token: unknown) => void;

  reportActivePluginTransaction: (transactionId: string, surface: string, details?: unknown) => void;
  listActivePluginTransactions: () => unknown;
  syncWorkbenchScope: (force?: boolean) => Promise<void>;
  bindCurrentSessionToTenant: (tenantId: string) => Promise<BindTenantResult>;
}

export function buildAgentHostFacade(deps: Partial<Record<keyof AgentHostFacade, (...args: any[]) => any>>): AgentHostFacade {
  const stub = (name: string) => () => {
    throw new Error(`agentHost.${name} is not implemented (buildAgentHostFacade received no implementation)`);
  };

  const NEVER_STUBBED = new Set(["then", "catch", "finally", "toJSON", "inspect", "constructor", "prototype", "toString", "valueOf"]);
  return new Proxy(deps, {
    get(target, property, receiver) {
      const value = Reflect.get(target, property, receiver);
      if (
        value === undefined &&
        typeof property === "string" &&
        !NEVER_STUBBED.has(property) &&
        !(property in target)
      ) {
        return stub(property);
      }
      return value;
    },
  }) as unknown as AgentHostFacade;
}

export type { AgentSession };

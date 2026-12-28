/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type SessionId = string;
export type ProviderId = string;
export type ModelId = string;
export type TraceId = string;

export interface AgentSessionInfo {
  sessionId: SessionId;
  cwd?: string;
  createdAt?: string;
   
  provider?: string;
   
  modelId: ModelId;
  title?: string;
  pinned?: boolean;
  archived?: boolean;
  expertId?: string | null;
}

export interface AgentModelRef {
  provider: ProviderId;
  id?: ModelId;
   
  label?: string;
}

export interface AgentModelRuntimeInfo {
  models: ReadonlyArray<AgentModelRef>;
   
  ready: boolean;
}

export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh";

export interface AgentSessionStats {
  totalMessages?: number;
  totalTokens?: number;
  inputTokens?: number;
  outputTokens?: number;
  durationMs?: number;
  model?: AgentModelRef;
  startedAt?: string;
}

export interface CompactionSettings {
  enabled: boolean;
  threshold?: number;
  preserveCount?: number;
}

export interface QueueItem {
  id: string;
  content: ReadonlyArray<{ type: "text"; text: string } | { type: "image"; mediaType: string; data: string; name?: string }>;
  mode: "queue" | "steer";
  createdAt: string;
}

export interface SessionAttachmentReadResult {
  ok: true;
  attachment: {
    id: string;
    contentType: string;
    data: string;
  };
}
export interface SessionAttachmentReadError {
  ok: false;
  error: string;
}
export type SessionAttachmentReadResultUnion = SessionAttachmentReadResult | SessionAttachmentReadError;

export type ModelProviderOrigin = "server" | "user-byok";

export interface ModelGovernancePolicySummary {
  serverProviderId: string;
  allowedUserByokKinds: readonly string[];
  maxUserByokProviders: number;
  userByokCount: number;
  serverConfigured: boolean;
  serverStatus: "unconfigured" | "synced" | "cached" | "error";
  serverSyncedAt?: string;
  serverError?: string;
}

export interface ServerCatalogSyncResult {
  ok: boolean;
  status: "unconfigured" | "synced" | "cached" | "error";
  endpointConfigured: boolean;
  modelsCount: number;
  syncedAt?: string;
  error?: string;
}

export interface ProviderConfig {
  id: ProviderId;
  baseUrl?: string;
  apiKey?: string;
  label?: string;
  providerKind?: string;
  apiBackend?: string;
  authScheme?: string;
  origin?: ModelProviderOrigin;
  editable?: boolean;
   
  meta?: Record<string, unknown>;
  enabled?: boolean;
}

export interface ModelConfig {
  id?: ModelId;
  modelId: ModelId;
  providerId: ProviderId;
  name?: string;
  displayName?: string;
  reasoning?: boolean;
  contextWindow?: number;
  maxOutputTokens?: number;
  input?: readonly ("text" | "image")[];
  cost?: { input: number; output: number; cacheRead?: number; cacheWrite?: number };
  enabled?: boolean;
  meta?: Record<string, unknown>;
}

export interface ProviderMutationResult {
  ok: boolean;
  providerId?: ProviderId;
  error?: { code: string; message: string };
}

export interface ModelMutationResult {
  ok: boolean;
  modelId: ModelId;
  error?: { code: string; message: string };
}

export interface PluginEntry {
  id: string;
  name: string;
  version?: string;
  enabled: boolean;
  description?: string;
   
  kind?: string;
}

export interface ToolEntry {
  name: string;
  label?: string;
  description?: string;
   
  registered: boolean;
}

export interface PluginEventRecord {
  id: string;
  type: string;
  payload: unknown;
  emittedAt: string;
   
  pluginId?: string;
}

export interface PluginInventoryEntry {
  id: string;
  path?: string;
  type: "profile" | "marketplace" | "built-in" | "user";
  enabled: boolean;
  version?: string;
}

export interface PluginSnapshot {
  inventory: ReadonlyArray<PluginInventoryEntry>;
  enabledIds: ReadonlyArray<string>;
  config: Record<string, unknown>;
   
  schemaVersion: number;
}

export interface RendererPluginEntry {
  id: string;
   
  moduleUrl: string;
   
  surface?: string;
  enabled: boolean;
}

export interface RendererPluginBootGraph {
   
  order: ReadonlyArray<string>;
   
  edges: Record<string, ReadonlyArray<string>>;
}

export type McpAuthStatus = "authorized" | "declined" | "pending" | "expired" | "unknown";

export interface McpServerStatus {
  name: string;
  serverName?: string;
  status: "connecting" | "ready" | "error" | "disabled";
  lastError?: string;
  toolCount?: number;
  emailProfile?: string;
  error?: string;
  tools: ReadonlyArray<ToolEntry>;
}

export interface McpCapabilityGovernance {
   
  allowPatterns: ReadonlyArray<string>;
   
  denyPatterns: ReadonlyArray<string>;
   
  perServer: Record<string, { allowed: boolean; reason?: string }>;
}

export interface McpAuthorizationResult {
  ok: boolean;
  serverName: string;
  status: McpAuthStatus;
  error?: { code: string; message: string };
}

export interface WorkspaceInfo {
  id: string;
  name: string;
  title?: string;
  createdAt: string;
  updatedAt: string;
  sessionCount: number;
}

export interface SessionListEntry {
  sessionId: SessionId;
  cwd?: string;
  title?: string;
  createdAt: string;
  updatedAt: string;
  archived: boolean;
  pinned: boolean;
  modelRef?: AgentModelRef;
  workspaceId?: string;
  expertId?: string | null;
}

export interface SessionTreeNode {
  session: SessionListEntry;
  children: ReadonlyArray<SessionTreeNode>;
}

export type SessionListResult = ReadonlyArray<SessionListEntry>;

export interface ForkSessionResult {
  ok: boolean;
  error?: string;
  sessionPath?: string;
  entryId?: string;
}

export interface SessionUsageInfo {
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  costUsd?: number;
  model?: AgentModelRef;
  startedAt?: string;
  durationMs?: number;
}

export interface SessionReadEntriesResult {
  ok: boolean;
  entries: ReadonlyArray<unknown>;
  cursor?: string;
  hasMore: boolean;
  error?: string;
}

export interface SessionFileResult {
  ok: boolean;
  path?: string;
  sizeBytes?: number;
  error?: string;
}

export interface RewindSessionResult {
  ok: boolean;
  error?: string;
  rewoundToEntryId?: string;
}

export interface RenameSessionResult {
  ok: boolean;
  error?: string;
}

export interface DeleteSessionResult {
  ok: boolean;
  error?: string;
}

export interface SetSessionFlagResult {
  ok: boolean;
  error?: string;
}

export interface SetAllArchivedResult {
  ok: boolean;
  archivedCount: number;
  error?: string;
}

export interface BindTenantResult {
  ok: boolean;
  error?: string;
  boundAt?: string;
}

export interface UpsertExpertResult {
  ok: boolean;
  error?: string;
}

export interface SubagentChildInfo {
  id: string;
  parentSessionId: SessionId;
  path: string;
  cwd: string;
}

export type SubagentChildren = ReadonlyArray<SubagentChildInfo>;

export interface SubagentHistoryResult {
  entries: ReadonlyArray<unknown>;
  hasMore: boolean;
}

export interface SubagentPromptResult {
  ok: boolean;
  acceptedAt?: string;
  error?: string;
}

export interface SubagentInterruptResult {
  ok: boolean;
  error?: string;
}

export interface KillTaskResult {
  ok: boolean;
  error?: string;
}

export interface ListRunningTasksResult {
  tasks: ReadonlyArray<{
    id: string;
    kind: string;
    description: string;
    status: "running" | "completed" | "failed";
    sessionId?: SessionId;
    startedAt: number;
  }>;
}

export interface RemoteContribution {
  packageName: string;
  kind: string;
  apply: (...args: unknown[]) => unknown;
}

export interface RemoteDispatchResult {
  handled: boolean;
  value?: unknown;
}

export interface DeepSeekCordisSnapshotInfo {
   
  services: number;
   
  capturedAt: number;
   
  snapshot?: unknown;
}

export interface DeepSeekNinsorBridgeDescription {
  tools: ReadonlyArray<ToolEntry>;
  extensions: ReadonlyArray<string>;
  model?: AgentModelRef;
}

export interface ProfilePackageEntry {
  name: string;
  version: string;
  installed: boolean;
  source: "profile" | "marketplace" | "user";
  description?: string;
}

export interface ProfileBundleInstallResult {
  ok: boolean;
  bundleName?: string;
  installedCount?: number;
  error?: string;
}

export interface CommandInfo {
  name: string;
  description?: string;
  source: "user" | "profile" | "built-in";
}

export interface SkillInfo {
  name: string;
  description?: string;
  source: "user" | "profile" | "built-in";
  path?: string;
}

export interface ResourceInventory {
  skills: ReadonlyArray<SkillInfo>;
  commands: ReadonlyArray<CommandInfo>;
  themes: ReadonlyArray<{ name: string; source: "user" | "profile" | "built-in" }>;
  extensions?: ReadonlyArray<{ id: string; name: string; sourceScope?: "user" | "project" | "profile"; health?: string }>;
  prompts?: ReadonlyArray<{ name: string; sourceScope?: string }>;
  diagnostics?: { lastReloadAt?: number; lastReloadStatus?: string; lastReloadError?: string };
}

export interface PluginReadinessInfo {
  phase: "pending" | "loading" | "ready" | "error";
  generation: number;
  transaction?: { id: string; kind: string; target: string; phase?: string; surface?: string };
  error?: string;
}

export interface AgentPresetInfo {
  id: string;
  name: string;
  description?: string;
  default?: boolean;
  modelRef?: AgentModelRef;
  toolAllowList?: ReadonlyArray<string>;
}

export interface InspirationParams {
  topic: string;
  context?: string;
  count?: number;
  source?: "user" | "profile" | "mixed";
}

export interface InspirationResult {
  inspirations: ReadonlyArray<{
    id: string;
    title: string;
    body: string;
    tags: ReadonlyArray<string>;
  }>;
}

export interface PromptDispatchResult {
  ok: true;
  sessionId: SessionId;
   
  queued: boolean;
   
  traceId?: TraceId;
}

export interface MutationAck {
  ok: boolean;
  error?: { code: string; message: string };
}

export interface UiRequestResolveResult {
  ok: boolean;
  error?: string;
}

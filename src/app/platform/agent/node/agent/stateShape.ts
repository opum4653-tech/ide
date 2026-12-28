/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { FSWatcher } from "node:fs";

import type {
  AgentSession,
  AgentSessionEvent,
  ExtensionFactory,
  ModelRuntime,
  DefaultResourceLoader,
  ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import type { Model } from "@earendil-works/pi-ai";
import type { Context } from "@app/cordis";
import type {
  HarnessPluginLoader,
  PluginProfile,
  PluginPatch,
  AppProfileOptions,
  AppNinsorExtensionSpec,
  PluginCommitMarker,
  PluginReadinessPhase,
  RendererPluginManifestEntry,
  TypertHostContribution,
  PluginStateStore,
  DeepSeekCordisRuntime,
  DeepSeekCordisRuntimeSnapshot,
} from "@app/pluginHost";
import type { HarnessCursorStore } from "@app/storage";
import type {
  HookPermissionDecision,
  HookPermissionRequest,
  HookRuntimeConfig,
  HookShellRunner,
} from "../tools/agentHooks";
import type { PermissionRule } from "@app/authPermission";
import type { NinsorAgentExtensionStatus } from "../extensions/extensions";
import type {
  ProviderRegistryRecord,
  ProviderRegistrySource,
} from "../providers/providerRegistry";
import type { PluginTransactionContext } from "../extensions/pluginLifecycle";
import type {
  RemoteDispatcher,
  RemoteContribution,
} from "../extensions/remoteDispatch";
import type { DeepSeekNinsorAgentRuntime } from "../process/agentService";
import type {
  SessionEventLog,
  SessionEventRecord,
} from "../sessions/sessionEventLog";
import type { SessionAttachmentStore } from "../sessions/sessionAttachments";
import type { PresetSessionRuntime } from "../extensions/presetSession";
import type { TerminalRuntime } from "../sandbox/terminalSandbox";
import type { SubprocessRuntime } from "../sandbox/subprocessSandbox";

export type AgentHostEventHandler = (event: AgentSessionEvent) => void;
export type AgentHostPluginEventHandler = (event: SessionEventRecord & { eventVersion: 1 }) => void;
export type {
  HookPermissionDecision,
  HookPermissionRequest,
  HookRuntimeConfig,
  HookShellRunner,
} from "../tools/agentHooks";
export type { PermissionRule } from "@app/authPermission";
export type { NinsorAgentExtensionStatus } from "../extensions/extensions";
export type {
  ProviderRegistryRecord,
  ProviderRegistrySource,
} from "../providers/providerRegistry";
export type { RemoteContribution } from "../extensions/remoteDispatch";
export type { RemoteDispatcher } from "../extensions/remoteDispatch";
export type { DeepSeekNinsorAgentRuntime } from "../process/agentService";
export type { SessionEventLog } from "../sessions/sessionEventLog";
export type { SessionAttachmentStore } from "../sessions/sessionAttachments";
export type { PresetSessionRuntime } from "../extensions/presetSession";
export type { TerminalRuntime } from "../sandbox/terminalSandbox";
export type { SubprocessRuntime } from "../sandbox/subprocessSandbox";
export type { PluginTransactionContext } from "../extensions/pluginLifecycle";

export interface NinsorAgentToolRegistry {
  registerTool: (tool: ToolDefinition) => () => void;
  list: () => ToolDefinition[];
  listLocal?: () => ToolDefinition[];
}

export type NinsorAgentPromptContentPart =
  | { type: "text"; text: string }
  | { type: "image"; mediaType: string; data: string; name?: string }
  | { type: "file"; mediaType: string; data: string; name?: string };

export type AgentHostPendingUiRequest = {
  kind: "question" | "permission";
  sessionId: string;
  generation?: number;
  resolve: (value: AgentHostUiRequestValue) => void;
  permission?: HookPermissionRequest;
};

export type AgentHostQuestionResponse = {
  answers: Record<string, string | string[]>;
  annotations: Record<string, { preview?: string; notes?: string }>;
};

export type AgentHostUiRequestValue =
  | string
  | boolean
  | AgentHostQuestionResponse
  | { decision: HookPermissionDecision }
  | undefined;

export interface AgentHostState {
  session: AgentSession | null;
  resolveSession?: (sessionId?: string) => AgentSession | null;
  setSessionBusy?: (sessionId: string, busy: boolean) => void;
  hasBusySession?: () => boolean;
  cwd: string | null;
  model: Model<any> | undefined;
  sessionUnsubscribe: (() => void) | null;

  extensionsBound: Promise<void> | null;
  eventHandlers: Set<AgentHostEventHandler>;
  pluginEventHandlers: Set<AgentHostPluginEventHandler>;
  context: Context | null;
  loader: HarnessPluginLoader | null;
  deepSeekCordisRuntime: DeepSeekCordisRuntime | null;
  deepSeekCordisSnapshot: DeepSeekCordisRuntimeSnapshot | null;
  deepSeekNinsorToolSync: (() => void) | null;
  sessionEventLog: SessionEventLog | null;
  harnessCursorStore: HarnessCursorStore | undefined;
  scopeKey?: string;
  sessionTenantBindings?: Map<string, { tenantId: string; subject: string; boundAt: string }>;
  eventSequence: number;
  sessionSequences: Map<string, number>;
  toolRegistry: NinsorAgentToolRegistry;
  pluginState: PluginStateStore | null;
  modelRuntime: ModelRuntime | null;
  ninsorAgentResourceLoader: DefaultResourceLoader | null;
  ninsorAgentRefreshPromise: Promise<void>;
  profileWatchers: FSWatcher[];
  profileReloadTimer: ReturnType<typeof setTimeout> | null;
  profileReloadPromise: Promise<void>;
  profileArtifactGeneration: number;
  activePluginTransactions: Map<string, PluginTransactionContext>;
  rendererPluginManifestCache: {
    generation: number;
    promise: Promise<RendererPluginManifestEntry[]>;
  } | null;
  profileOptions: AppProfileOptions | null;
  profileBundle: PluginProfile | null;
  activePluginProfile: PluginProfile | null;

  userExtensionResult: {
    loaded: number;
    failed: number;
    failedIds: string[];
  } | null;

  profilePackageJson: string | undefined;
  profilePackagePaths: string[];
  profileNinsorExtensions: readonly AppNinsorExtensionSpec[];
  profileNinsorPackagePaths: string[];
  profileNinsorResourcePaths: {
    extensions: string[];
    skills: string[];
    prompts: string[];
    themes: string[];
  };
  ninsorAgentNativeResourcePaths: {
    skills: string[];
    prompts: string[];
    themes: string[];
  };
  ninsorAgentMarketplaceResourcePaths: {
    extensions: string[];
    skills: string[];
    prompts: string[];
    themes: string[];
  };
  ninsorAgentMarketplaceAgentFiles: Array<{ path: string; content: string }>;
  ninsorAgentExtensionPaths: string[];
  ninsorAgentExtensionFactories: Array<{ name: string; factory: ExtensionFactory; hidden: true }>;
  hookConfigs: HookRuntimeConfig[];
  ninsorAgentExtensionStatuses: NinsorAgentExtensionStatus[];
  ninsorAgentExtensionOverrides: Record<string, { enabled?: boolean; config?: unknown }>;

  ninsorAgentExtensionPolicy: {
    allowlistPackageNames: string[];
    denylistPackageNames: string[];
  };
  ninsorAgentExtensionNeedsReviewIds: string[];
  baseProfile: PluginProfile | null;
  storedLayers: PluginPatch[][];
  toolRegistryRevision: number;
  ninsorAgentGeneration?: number;
  pendingUiRequests: Map<string, AgentHostPendingUiRequest>;
  hookPermissionSessionRules: Map<string, PermissionRule[]>;
  extensionEditorText: Map<string, string>;
  extensionToolsExpanded: Map<string, boolean>;
  runningTasks: Map<string, {
    id: string;
    kind: string;
    description: string;
    status: "running" | "completed" | "failed";
    sessionId?: string;
    startedAt: number;
    abortController?: AbortController;
  }>;
  jobsRegistry: Map<string, HostJobRecord>;
  continuableSubagents: Map<string, {
    id: string;
    parentSessionId: string;
    session: AgentSession;
    role: string;
    mode: "one-shot" | "continuable";
    startedAt: number;
    controller: AbortController;
    unsubscribe: () => void;
  }>;
  deepSeekAgents: Map<string, DeepSeekNinsorAgentRuntime>;
  capabilityEventBridgeUnsubscribe: (() => void) | null;
  typertRegistryUnsubscribe: (() => void) | null;
  remoteDispatcher: RemoteDispatcher;
  profileRemoteContributions: Map<string, RemoteContribution>;
  profileTypertContributions: Map<string, {
    contribution: TypertHostContribution;
    dispose: () => void;
    remoteDispose?: () => void;
  }>;
  pluginCommitGeneration: number;
  lastPluginCommitTransactionId?: string;
  lastPluginCommitMarker?: PluginCommitMarker;
  pluginReadiness: {
    phase: PluginReadinessPhase;
    generation: number;
    transaction?: { id: string; kind: string; target: string; phase?: string; surface?: string };
    error?: string;
  };

  providerRegistry: Map<string, ProviderRegistryRecord>;
  queueMirror: Array<{
    content: Array<
      { type: "text"; text: string } | { type: "image"; mediaType: string; data: string; name?: string }
    >;
    mode: "queue" | "steer";
  }> | null;
  attachmentStore: SessionAttachmentStore;
  presetSessionRuntime: PresetSessionRuntime | null;
  terminalRuntime: TerminalRuntime | null;
  subprocessRuntime: SubprocessRuntime | null;
}

export interface HostJobRecord {
  id: string;
  sessionId?: string;
  startedAt: number;
  finishedAt?: number;
  kind: string;
  description: string;
  status: "running" | "completed" | "failed";
  controller?: AbortController;
  stop?: () => void | Promise<void>;
  output?: string;
  error?: string;
}
export type { ToolDefinition } from "@earendil-works/pi-coding-agent";

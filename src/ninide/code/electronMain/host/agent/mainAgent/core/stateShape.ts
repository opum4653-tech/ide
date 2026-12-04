/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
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
import type { Context } from "@ninide/cordis";
import type {
  HarnessPluginLoader,
  PluginProfile,
  PluginPatch,
  NinIDEProfileOptions,
  NinIDEPiExtensionSpec,
  PluginCommitMarker,
  PluginReadinessPhase,
  RendererPluginManifestEntry,
  TypertHostContribution,
  PluginStateStore,
  DeepSeekCordisRuntime,
  DeepSeekCordisRuntimeSnapshot,
} from "@ninide/plugin-host";
import type { HarnessCursorStore } from "@ninide/storage";
import type {
  HookPermissionDecision,
  HookPermissionRequest,
  HookRuntimeConfig,
  HookShellRunner,
} from "../../../core/agentHooks";
import type { PermissionRule } from "@ninide/auth-permission";
import type { PiExtensionStatus } from "../../../pi/piExtensions";
import type {
  ProviderRegistryRecord,
  ProviderRegistrySource,
} from "../agentHostProviderRegistry";
import type { PluginTransactionContext } from "../../../plugins/pluginLifecycle";
import type {
  RemoteDispatcher,
  RemoteContribution,
} from "../../../../harness/remoteDispatch";
import type { DeepSeekPiAgentRuntime } from "../../../../deepseek/deepseekRuntime";
import type {
  SessionEventLog,
  SessionEventRecord,
} from "../../../../session/sessionEventLog";
import type { SessionAttachmentStore } from "../../../../session/sessionAttachments";
import type { PresetSessionRuntime } from "../../../presets/presetSessionRuntime";
import type { TerminalRuntime } from "../../../../deepseek/terminalRuntime";
import type { SubprocessRuntime } from "../../../../deepseek/subprocessRuntime";

export type AgentHostEventHandler = (event: AgentSessionEvent) => void;
export type AgentHostPluginEventHandler = (event: SessionEventRecord & { eventVersion: 1 }) => void;
export type {
  HookPermissionDecision,
  HookPermissionRequest,
  HookRuntimeConfig,
  HookShellRunner,
} from "../../../core/agentHooks";
export type { PermissionRule } from "@ninide/auth-permission";
export type { PiExtensionStatus } from "../../../pi/piExtensions";
export type {
  ProviderRegistryRecord,
  ProviderRegistrySource,
} from "../agentHostProviderRegistry";
export type { RemoteContribution } from "../../../../harness/remoteDispatch";
export type { RemoteDispatcher } from "../../../../harness/remoteDispatch";
export type { DeepSeekPiAgentRuntime } from "../../../../deepseek/deepseekRuntime";
export type { SessionEventLog } from "../../../../session/sessionEventLog";
export type { SessionAttachmentStore } from "../../../../session/sessionAttachments";
export type { PresetSessionRuntime } from "../../../presets/presetSessionRuntime";
export type { TerminalRuntime } from "../../../../deepseek/terminalRuntime";
export type { SubprocessRuntime } from "../../../../deepseek/subprocessRuntime";
export type { PluginTransactionContext } from "../../../plugins/pluginLifecycle";

export interface PiToolRegistry {
  registerTool: (tool: ToolDefinition) => () => void;
  list: () => ToolDefinition[];
  listLocal?: () => ToolDefinition[];
}

export type PiPromptContentPart =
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
  deepSeekPiToolSync: (() => void) | null;
  sessionEventLog: SessionEventLog | null;
  harnessCursorStore: HarnessCursorStore | undefined;
  scopeKey?: string;
  sessionTenantBindings?: Map<string, { tenantId: string; subject: string; boundAt: string }>;
  eventSequence: number;
  sessionSequences: Map<string, number>;
  toolRegistry: PiToolRegistry;
  pluginState: PluginStateStore | null;
  modelRuntime: ModelRuntime | null;
  piResourceLoader: DefaultResourceLoader | null;
  piRefreshPromise: Promise<void>;
  profileWatchers: FSWatcher[];
  profileReloadTimer: ReturnType<typeof setTimeout> | null;
  profileReloadPromise: Promise<void>;
  profileArtifactGeneration: number;
  activePluginTransactions: Map<string, PluginTransactionContext>;
  rendererPluginManifestCache: {
    generation: number;
    promise: Promise<RendererPluginManifestEntry[]>;
  } | null;
  profileOptions: NinIDEProfileOptions | null;
  profileBundle: PluginProfile | null;
  activePluginProfile: PluginProfile | null;

  userExtensionResult: {
    loaded: number;
    failed: number;
    failedIds: string[];
  } | null;

  dshCoreExtensionResult: {
    loaded: number;
    failed: number;
    failedIds: string[];
  } | null;

  dshCoreExtensionPathsOverride: readonly string[];
  profilePackageJson: string | undefined;
  profilePackagePaths: string[];
  profilePiExtensions: readonly NinIDEPiExtensionSpec[];
  profilePiPackagePaths: string[];
  profilePiResourcePaths: {
    extensions: string[];
    skills: string[];
    prompts: string[];
    themes: string[];
  };
  piNativeResourcePaths: {
    skills: string[];
    prompts: string[];
    themes: string[];
  };
  piMarketplaceResourcePaths: {
    extensions: string[];
    skills: string[];
    prompts: string[];
    themes: string[];
  };
  piMarketplaceAgentFiles: Array<{ path: string; content: string }>;
  piExtensionPaths: string[];
  piExtensionFactories: Array<{ name: string; factory: ExtensionFactory; hidden: true }>;
  hookConfigs: HookRuntimeConfig[];
  piExtensionStatuses: PiExtensionStatus[];
  piExtensionOverrides: Record<string, { enabled?: boolean; config?: unknown }>;

  piExtensionPolicy: {
    allowlistPackageNames: string[];
    denylistPackageNames: string[];
  };
  piExtensionNeedsReviewIds: string[];
  baseProfile: PluginProfile | null;
  storedLayers: PluginPatch[][];
  toolRegistryRevision: number;
  piGeneration?: number;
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
  deepSeekAgents: Map<string, DeepSeekPiAgentRuntime>;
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

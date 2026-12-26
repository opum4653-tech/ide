/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join } from "node:path";

import type { AgentHostState, AgentHostEventHandler, AgentHostPluginEventHandler } from "./stateShape";

export function createDefaultAgentHostState(): AgentHostState {
  const eventHandlers = new Set<AgentHostEventHandler>();
  const pluginEventHandlers = new Set<AgentHostPluginEventHandler>();

  const tools = new Map<string, never>();
  const toolRegistry = {
    registerTool: (tool: { name: string }) => {
      if (!tool?.name) throw new Error("app-tool: name is required");
      return () => true;
    },
    list: () => [...tools.values()],
    listLocal: () => [...tools.values()],
  };

  const baseResourcePaths = { extensions: [], skills: [], prompts: [], themes: [] } as const;

  return {
    session: null,
    cwd: null,
    model: undefined,
    sessionUnsubscribe: null,
    eventHandlers,
    pluginEventHandlers,
    context: null,
    loader: null,
    deepSeekCordisRuntime: null,
    deepSeekCordisSnapshot: null,
    deepSeekNinsorToolSync: null,
    sessionEventLog: null,
    harnessCursorStore: undefined,
    scopeKey: undefined,
    sessionTenantBindings: undefined,
    eventSequence: 0,
    sessionSequences: new Map(),
    toolRegistry,
    pluginState: null,
    modelRuntime: null,
    ninsorAgentResourceLoader: null,
    ninsorAgentRefreshPromise: Promise.resolve(),
    profileWatchers: [],
    profileReloadTimer: null,
    profileReloadPromise: Promise.resolve(),
    profileArtifactGeneration: 0,
    activePluginTransactions: new Map(),
    rendererPluginManifestCache: null,
    userExtensionResult: null,
    profileOptions: null,
    profileBundle: null,
    activePluginProfile: null,
    profilePackageJson: undefined,
    profilePackagePaths: [],
    profileNinsorExtensions: [],
    profileNinsorPackagePaths: [],
    profileNinsorResourcePaths: { extensions: [], skills: [], prompts: [], themes: [] },
    ninsorAgentNativeResourcePaths: { skills: [], prompts: [], themes: [] },
    ninsorAgentMarketplaceResourcePaths: baseResourcePaths,
    ninsorAgentMarketplaceAgentFiles: [],
    ninsorAgentExtensionPaths: [],
    ninsorAgentExtensionFactories: [],
    hookConfigs: [],
    ninsorAgentExtensionStatuses: [],
    ninsorAgentExtensionOverrides: {},
    ninsorAgentExtensionNeedsReviewIds: [],
    ninsorAgentExtensionPolicy: { allowlistPackageNames: [], denylistPackageNames: [] },
    baseProfile: null,
    storedLayers: [],
    toolRegistryRevision: 0,
    pendingUiRequests: new Map(),
    hookPermissionSessionRules: new Map(),
    extensionEditorText: new Map(),
    extensionToolsExpanded: new Map(),
    runningTasks: new Map(),
    jobsRegistry: new Map(),
    continuableSubagents: new Map(),
    deepSeekAgents: new Map(),
    capabilityEventBridgeUnsubscribe: null,
    typertRegistryUnsubscribe: null,

    remoteDispatcher: {
      register: () => {},
      unregister: () => {},
      dispatch: async () => null,
    } as unknown as AgentHostState["remoteDispatcher"],
    profileRemoteContributions: new Map(),
    profileTypertContributions: new Map(),
    pluginCommitGeneration: 0,
    lastPluginCommitTransactionId: undefined,
    lastPluginCommitMarker: undefined,
    pluginReadiness: { phase: "idle", generation: 0 },
    providerRegistry: new Map(),
    queueMirror: null,

    attachmentStore: {
      add: async () => ({}),
      read: async () => null,
      remove: async () => false,
    } as unknown as AgentHostState["attachmentStore"],
    presetSessionRuntime: null,
    terminalRuntime: null,
    subprocessRuntime: null,
  } as unknown as AgentHostState;
}

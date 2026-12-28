/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join } from "node:path";
import type { AgentSession, ToolDefinition } from "@earendil-works/pi-coding-agent";
import type { Model } from "@earendil-works/pi-ai";
import { agentHome } from "@app/storage";
import type { DefaultNinsorPackageResult, PluginStatus, RendererPluginManifestEntry } from "@app/pluginHost";
import { serializeRemoteContribution } from "@app/pluginHost";
import type { DeepSeekConnectionDispatchContext } from "../process/agentService";
import { RemoteDispatcher } from "../extensions/remoteDispatch";
import { SessionAttachmentStore } from "../sessions/sessionAttachments";
import { syncWorkbenchScope } from "../permissions/workbenchScopeSync";
import { defaultAgentWorkspaceDir, isPathWithin, ninsorAgentHome, ninsorAgentSessionDir } from "./agentPaths";
import { buildPluginLifecycleFacade } from "./facade/pluginLifecycleFacade";
import { buildProfileFacade } from "./facade/profileFacade";
import { buildSessionLifecycleFacade } from "./facade/sessionLifecycleFacade";
import { buildSessionCapabilityWrappers } from "./sessionCapabilityWrappers";
import { createDefaultAgentHostState } from "./defaultState";
import { buildAgentHostFacade } from "./buildAgentFacade";
import { registerLifecycleDefaultState, init, rebindSession, dispose, bindRendererEventEmitter, emitRendererEvent, telemetrySink, assistantMessageText, createTeamRunner, resolveUiRequest } from "./lifecyclePublic";
import { evaluateFilesystemCapabilityPolicy, DEFAULT_FILESYSTEM_POLICY, type FilesystemCapabilityPolicy } from "./filesystemCapabilityPolicy";
import { installInitOrchestration } from "./initOrchestration";
import { createHostRuntimeInitializer } from "./agentInit";
import type { AgentHostState, AgentHostEventHandler as EventHandler, NinsorAgentToolRegistry } from "./stateShape";
import { publicQueueItems } from "../sessions/sessionQueueItems";
import { paginateHistoryEntries } from "../sessions/pagination";
import { enqueueLifecycle, getInitialisationPromise } from "./lifecycle";
import type { NinsorAgentProfileSnapshot } from "../extensions/profile/snapshot";
import {
  installModelConfig,
  installServerCatalog,
  getModelGovernancePolicy,
  syncServerModelsCatalog,
  readModelsConfig,
  saveProvider,
  saveModel,
  toggleModelVisibility,
  deleteModel,
  deleteProvider,
} from "../providers";
import { deepSeekCordisSnapshot, deepSeekNinsorBridgeDescription, invokeDeepSeekCordis, invokeRemote } from "../extensions/bridge/bridge";
import { getHarnessSessionCursors, setHarnessSessionCursors, getHarnessResumeToken, setHarnessResumeToken, listCommands, listSkills, resourceInventory } from "./streamCursors";
import { reloadMcp, authorizeMcp, cancelMcpAuthorization, mcpStatus, mcpCapabilityGovernance } from "../extensions/mcpService";
import {
  remoteServiceContext, ensureTypertReady, listWorkspaces, createWorkspace, renameWorkspace, deleteWorkspace,
  insertWorkspaceBefore, insertWorkspaceSessionBefore, archiveWorkspaceSession, bindCurrentSessionToTenant,
} from "../permissions/workbenchScope";
import { getSession, onEvent, onPluginEvent, prompt, promptContent, updateSessionQueue, readSessionAttachment, steer, followUp, abort } from "./agentPrompt";
import { setModel, setThinkingLevel, getModel, getModelRuntime, getCwd, authStatus, providerCatalog } from "../providers/agentModel";
import { loadSession, sessionInfo, sessionUsage, sessionFileResult, rewindSession, renameSession, deleteSession, readPersistedSessionEntries } from "../sessions/sessionStore";
import { listSessions, updateSessionMetadata, clearSessionMetadata, setSessionArchived, setAllArchived, setSessionExpert, setSessionPinned } from "../sessions/sessionMetadata";
import { restoreSingleFileSnapshot, acceptFileSnapshots, listFileDecisions } from "../sessions/rewindSnapshot";
import {
  listRunningTasks, listSubagentChildren, listSessionJobs, subagentHistory, promptSubagent, interruptSubagent, killTask, inspirationGenerate,
  type HarnessSubagentEntry, type HarnessJobView,
} from "../subagents/common/runtime";
import { pluginSnapshot, pluginEvents, pluginEventLogCursor, reportActivePluginTransaction, listActivePluginTransactions } from "../extensions/pluginState";
import { getStoredPluginState, listRendererPluginEntries, rendererPluginBootGraph, resolveRendererPluginModule } from "../extensions/pluginService";
import {
  setPluginEnabled, reloadPlugin, reloadNinsorExtensions, updateExtensionPolicy, reloadNinsorRuntime, updatePluginConfig, resetPluginState, listPluginInventory,
} from "../extensions/pluginMutations";
import { sessionBaselines, sessionProjectionBaseline } from "../sessions/sessionProjection";
import { createToolRegistryStub, listAllNinsorSessions, persistedSessionPath } from "../extensions/sessionFactories";
import { discoverRendererPluginManifest as discoverRendererPluginManifestImpl } from "../extensions/profile/rendererManifest";
import { startProfileWatchers as startProfileWatchersImpl } from "../extensions/profile/watchers";
import { setProfileNinsorResourcePaths, refreshMarketplaceNinsorResourcePaths, profileArtifactModuleUrl } from "../extensions/profile/resourcePaths";
import { profilePackages } from "../extensions/profile/unifiedPackages";
import { installDefaultNinsorPackages } from "../extensions/defaultPackageInstaller";
import { emitPluginEvent, pluginLifecycleQueue, pluginReadiness } from "../extensions/pluginEventBus";
import { mountConfiguredAgentPreset, selectAgentPreset } from "../extensions/presetController";
import { createSubagentResourceLoader } from "../extensions/presetHelpers";
import { configureNinsorExtensions, reportNinsorExtensionErrors } from "../extensions/extensionConfigure";
import { captureReloadableContextServices, restoreCapturedContextServices } from "./contextServicesSnapshot";
import { scheduleProfileReload, rollbackNinsorProfile } from "../extensions/profileReloadTransaction";
import { reconcileProfileArtifacts, discoverProfileRemoteContributions, discoverProfileTypertContributions } from "../extensions/profileArtifactReconciler";
import { newSession, ensureNewSession } from "../sessions/sessionSwap";
import * as ninsorAgentResources from "../extensions/extensionResources";

export interface WorkspaceProjection {
  workspaceId: string;
  cwd: string;
  path: string;
  title: string;
  sessionCount: number;
  sessionIds: string[];
  createdAt: string;
  updatedAt: string;
  lastTitle?: string;
  archivedSessionIds: string[];
}

export type NinsorAgentPromptContentPart =
  | { type: "text"; text: string }
  | { type: "image"; mediaType: string; data: string; name?: string };

export interface NinsorAgentAgentRuntime {
  readonly tools: NinsorAgentToolRegistry;
  getSession(sessionId?: string): AgentSession | null;
  getModel(): Model<any> | undefined;
  prompt(text: string): Promise<void>;
  abort(): Promise<void>;
  setModel(modelId: string): Promise<void>;
  onEvent(handler: EventHandler): () => void;
}

export type { AgentHostState, AgentSession, NinsorAgentProfileSnapshot, HarnessSubagentEntry, HarnessJobView, FilesystemCapabilityPolicy };

export const state: AgentHostState = {
  ...createDefaultAgentHostState(),
  extensionsBound: null,
  toolRegistry: createToolRegistryStub(),
  remoteDispatcher: new RemoteDispatcher(() => []),
  attachmentStore: new SessionAttachmentStore(join(agentHome(), "app-attachments")),
};

registerLifecycleDefaultState(state);
export const lifecycleAppendQueues = new Map<string, Promise<void>>();

const pluginLifecycleFacade = buildPluginLifecycleFacade(state);
const profileFacade = buildProfileFacade(state);
buildSessionLifecycleFacade(state);
const { installProfileBundle, removeProfileBundle } = pluginLifecycleFacade;
const { profileResourceWatchPaths, listProfileRemoteContributions } = profileFacade;

function listPlugins(): PluginStatus[] {
  return state.loader?.list() ?? [];
}

export function modelFacingPresetTools(): ToolDefinition[] {
  return state.presetSessionRuntime?.modelFacingTools ?? state.toolRegistry.list();
}

export const { initialize } = createHostRuntimeInitializer({
  state,
  lifecycleAppendQueues,
  listPlugins,
  modelFacingPresetTools,
  profileResourceWatchPaths,
});

queueMicrotask(() => {
  installInitOrchestration({ initialize, enqueueLifecycle });
});

export function waitUntilReady(): Promise<void> {
  const ready = state.modelRuntime && state.context && state.session
    ? Promise.resolve()
    : getInitialisationPromise() ?? init();
  return ready.then(async () => {
    await state.extensionsBound;
  });
}

export async function invokeConnection(
  method: string,
  payload: unknown,
  request: DeepSeekConnectionDispatchContext = { authority: "loopback" },
): Promise<{ handled: boolean; value?: unknown }> {
  const connection = state.context?.get("connection") as {
    dispatch?: (m: string, p: unknown, signal: AbortSignal, req: DeepSeekConnectionDispatchContext) => Promise<{ handled: boolean; value?: unknown }>;
  } | undefined;
  if (!connection?.dispatch) return { handled: false };
  return connection.dispatch(method, payload, new AbortController().signal, request);
}

export async function reloadProfile(): Promise<void> {
  scheduleProfileReload();
  await new Promise<void>((resolvePromise) => setTimeout(resolvePromise, 160));
  await state.profileReloadPromise;
}

export async function startProfileWatchers(): Promise<void> {
  return startProfileWatchersImpl(state, () => scheduleProfileReload(), () => profileResourceWatchPaths());
}

export async function discoverRendererPluginManifest(): Promise<RendererPluginManifestEntry[]> {
  return discoverRendererPluginManifestImpl(state, profileArtifactModuleUrl);
}

const sessionCapabilityWrappers = buildSessionCapabilityWrappers({ state, ninsorAgentSessionDir });
installModelConfig({ state, ninsorAgentHome });
installServerCatalog({ state, ninsorAgentHome });

const invokeRemoteBound = (request: unknown) => invokeRemote({
  context: state.context as { get?: (key: string) => unknown } | null,
  remoteDispatcher: state.remoteDispatcher as never,
  remoteServiceContext,
  request,
});

export const agentHost = buildAgentHostFacade({
  getContext: () => state.context,
  listAgentPresets: (cwd?: string | null) => ninsorAgentResources.listAgentPresets(cwd ?? state.cwd),
  currentAgentPreset: () => state.presetSessionRuntime?.id ?? null,
  listTools: () => state.toolRegistry.list().map((tool) => ({ name: tool.name, label: tool.label, description: tool.description })),
  readSessionEntries: async (sessionId: string) => {
    const active = state.resolveSession?.(sessionId) ?? (state.session?.sessionId === sessionId ? state.session : null);
    if (active) return active.sessionManager.getEntries();
    return readPersistedSessionEntries(sessionId);
  },
  registerRemote: (contribution: unknown) => state.remoteDispatcher.register(serializeRemoteContribution(contribution), remoteServiceContext()),
  unregisterRemote: (packageName: unknown) => state.remoteDispatcher.unregister(packageName as string),
  init,
  waitUntilReady,
  dispose,
  getSession,
  getSessionCwd: (sessionId?: string) => {
    const active = (sessionId && state.resolveSession?.(sessionId)) || state.session;
    return (active as { cwd?: string } | null)?.cwd ?? state.cwd ?? defaultAgentWorkspaceDir();
  },
  extensionsBound: () => state.extensionsBound,
  onEvent,
  onPluginEvent,
  prompt,
  promptContent,
  steer,
  followUp,
  abort,
  setModel,
  setThinkingLevel,
  getModel,
  getModelRuntime,
  getCwd,
  selectAgentPreset,
  authStatus,
  providerCatalog,
  getModelGovernancePolicy,
  syncServerModelsCatalog,
  listPlugins,
  pluginInventory: listPluginInventory,
  pluginSnapshot,
  pluginEvents,
  pluginEventLogCursor,
  setPluginEnabled,
  reloadPlugin,
  reloadNinsorExtensions,
  updateExtensionPolicy,
  reloadNinsorRuntime,
  updatePluginConfig,
  getStoredPluginState: () => getStoredPluginState(state),
  resetPluginState,
  getToolRegistry: () => state.toolRegistry,
  profilePackages,
  installDefaultNinsorPackages,
  installProfileBundle,
  removeProfileBundle,
  listRendererPluginEntries: () => listRendererPluginEntries(state, discoverRendererPluginManifest),
  rendererPluginBootGraph: () => rendererPluginBootGraph(state, discoverRendererPluginManifest),
  resolveRendererPluginModule: (moduleKey: string) => resolveRendererPluginModule(state, moduleKey, discoverRendererPluginManifest),
  listProfileRemoteContributions,
  ensureTypertReady,
  newSession,
  ensureNewSession,
  loadSession,
  sessionInfo,
  sessionUsage,
  sessionFile: sessionFileResult,
  rewindSession,
  restoreSingleFile: (sessionId, filePath, options) => restoreSingleFileSnapshot(state, sessionId, filePath, options),
  acceptFiles: (sessionId, filePath, options) => acceptFileSnapshots(state, sessionId, filePath, options),
  listFileDecisions: (sessionId, cwd) => listFileDecisions(state, sessionId, cwd),
  reloadMcp: () => reloadMcp(state),
  authorizeMcp: (serverName, signal) => authorizeMcp(state, serverName, signal),
  cancelMcpAuthorization: (serverName) => cancelMcpAuthorization(state, serverName),
  mcpStatus: () => mcpStatus(state),
  mcpCapabilityGovernance: () => mcpCapabilityGovernance(state),
  resolveUiRequest,
  renameSession,
  deleteSession,
  setSessionPinned,
  setSessionArchived,
  setAllArchived,
  setSessionExpert,
  clearSessionMetadata,
  saveProvider,
  saveModel,
  toggleModelVisibility,
  deleteProvider,
  deleteModel,
  listSessions,
  listWorkspaces,
  createWorkspace,
  renameWorkspace,
  deleteWorkspace,
  insertWorkspaceBefore,
  insertWorkspaceSessionBefore,
  archiveWorkspaceSession,
  invokeRemote: invokeRemoteBound,
  deepSeekCordisSnapshot,
  deepSeekNinsorBridgeDescription,
  invokeDeepSeekCordis,
  invokeConnection,
  sessionBaselines,
  sessionProjectionBaseline,
  listCommands,
  listSkills,
  resourceInventory,
  pluginReadiness,
  listRunningTasks,
  listSubagentChildren,
  listSessionJobs,
  subagentHistory,
  promptSubagent,
  interruptSubagent,
  killTask,
  inspirationGenerate,
  getHarnessSessionCursors,
  setHarnessSessionCursors,
  getHarnessResumeToken,
  setHarnessResumeToken,
  updateSessionQueue,
  readSessionAttachment,
  reportActivePluginTransaction,
  listActivePluginTransactions,
  syncWorkbenchScope,
  bindCurrentSessionToTenant: () => bindCurrentSessionToTenant(),
  ...sessionCapabilityWrappers,
});

export {
  ninsorAgentHome,
  isPathWithin,
  ninsorAgentSessionDir,
  publicQueueItems,
  paginateHistoryEntries,
  setProfileNinsorResourcePaths,
  refreshMarketplaceNinsorResourcePaths,
  profileArtifactModuleUrl,
  listAllNinsorSessions,
  persistedSessionPath,
  captureReloadableContextServices,
  restoreCapturedContextServices,
  scheduleProfileReload,
  rollbackNinsorProfile,
  reconcileProfileArtifacts,
  discoverProfileRemoteContributions,
  discoverProfileTypertContributions,
  emitPluginEvent,
  pluginLifecycleQueue,
  mountConfiguredAgentPreset,
  selectAgentPreset,
  createSubagentResourceLoader,
  configureNinsorExtensions,
  reportNinsorExtensionErrors,
  init,
  rebindSession,
  dispose,
  bindRendererEventEmitter,
  emitRendererEvent,
  telemetrySink,
  assistantMessageText,
  createTeamRunner,
  resolveUiRequest,
  readModelsConfig,
  reportActivePluginTransaction,
  listActivePluginTransactions,
  evaluateFilesystemCapabilityPolicy,
  DEFAULT_FILESYSTEM_POLICY,
  profilePackages,
  installDefaultNinsorPackages,
  syncWorkbenchScope,
};

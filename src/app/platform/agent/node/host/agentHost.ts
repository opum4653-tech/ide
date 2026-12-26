/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getMainWindowViaBridge } from "../../../../code/electronMain/agentSlot/workerBridge";
import { join } from "node:path";
import type { AgentSession, ToolDefinition } from "@earendil-works/pi-coding-agent";
import type { Model } from "@earendil-works/pi-ai";
import { agentHome } from "@app/storage";
import type { DefaultNinsorPackageResult, PluginStatus, RendererPluginManifestEntry } from "@app/pluginHost";
import { serializeRemoteContribution } from "@app/pluginHost";
import type { DeepSeekConnectionDispatchContext } from "../../../../code/electronMain/deepseek/deepseekRuntime";
import { RemoteDispatcher } from "../../../../code/electronMain/harness/remoteDispatch";
import { SessionAttachmentStore } from "../../../../code/electronMain/session/sessionAttachments";
import { syncWorkbenchScope } from "../../../../code/electronMain/host/permissions/workbenchScopeSync";
import { defaultAgentWorkspaceDir, isPathWithin, ninsorAgentHome, ninsorAgentSessionDir } from "./core/hostPaths";
import { buildPluginLifecycleFacade } from "../../../../code/electronMain/host/composition/facade/pluginLifecycleFacade";
import { buildProfileFacade } from "../../../../code/electronMain/host/composition/facade/profileFacade";
import { buildSessionLifecycleFacade } from "../../../../code/electronMain/host/composition/facade/sessionLifecycleFacade";
import { buildSessionCapabilityWrappers } from "../../../../code/electronMain/host/composition/sessionCapabilityWrappers";
import { createDefaultAgentHostState } from "./core/defaultState";
import { buildAgentHostFacade } from "../../../../code/electronMain/host/composition/buildAgentHostFacade";
import { registerLifecycleDefaultState, init, rebindSession, dispose, bindRendererEventEmitter, emitRendererEvent, telemetrySink, assistantMessageText, createTeamRunner, resolveUiRequest } from "../../../../code/electronMain/host/composition/lifecyclePublic";
import { quitGateState } from "../../../../code/electronMain/host/composition/installHostModules";
import { evaluateFilesystemCapabilityPolicy, DEFAULT_FILESYSTEM_POLICY, type FilesystemCapabilityPolicy } from "../../../../code/electronMain/host/composition/filesystemCapabilityPolicy";
import { installInitOrchestration } from "./core/initOrchestration";
import { createHostRuntimeInitializer } from "./core/hostRuntimeInit";
import { installQuitGate } from "../../../../code/electronMain/host/composition/lifecycle/quitGate";
import type { HarnessTaskSnapshot } from "../../../../code/electronMain/host/composition/lifecycle/quitTaskPolicy";
import type { AgentHostState, AgentHostEventHandler as EventHandler, NinsorAgentToolRegistry } from "./core/stateShape";
import { publicQueueItems } from "../../../../code/electronMain/host/sessions/sessionQueueItems";
import { paginateHistoryEntries } from "../../../../code/electronMain/host/sessions/pagination";
import { enqueueLifecycle, getInitialisationPromise } from "./core/lifecycle";
import type { NinsorAgentProfileSnapshot } from "../../../../code/electronMain/host/plugins/profile/snapshot";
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
} from "../../../../code/electronMain/host/providers";
import { deepSeekCordisSnapshot, deepSeekNinsorBridgeDescription, invokeDeepSeekCordis, invokeRemote } from "../../../../code/electronMain/host/providers/deepseek/bridge";
import { getHarnessSessionCursors, setHarnessSessionCursors, getHarnessResumeToken, setHarnessResumeToken, listCommands, listSkills, resourceInventory } from "./core/harnessCursors";
import { reloadMcp, authorizeMcp, cancelMcpAuthorization, mcpStatus, mcpCapabilityGovernance } from "../../../../code/electronMain/host/plugins/mcpRuntime";
import {
  remoteServiceContext, ensureTypertReady, listWorkspaces, createWorkspace, renameWorkspace, deleteWorkspace,
  insertWorkspaceBefore, insertWorkspaceSessionBefore, archiveWorkspaceSession, bindCurrentSessionToTenant,
} from "../../../../code/electronMain/host/permissions/workbenchScope";
import { getSession, onEvent, onPluginEvent, prompt, promptContent, updateSessionQueue, readSessionAttachment, steer, followUp, abort } from "./agentPrompt";
import { setModel, setThinkingLevel, getModel, getModelRuntime, getCwd, authStatus, providerCatalog } from "./agentModel";
import { loadSession, sessionInfo, sessionUsage, sessionFileResult, rewindSession, renameSession, deleteSession, readPersistedSessionEntries } from "../../../../code/electronMain/host/sessions/sessionStore";
import { listSessions, updateSessionMetadata, clearSessionMetadata, setSessionArchived, setAllArchived, setSessionExpert, setSessionPinned } from "../../../../code/electronMain/host/sessions/sessionMetadata";
import { restoreSingleFileSnapshot, acceptFileSnapshots, listFileDecisions } from "../../../../code/electronMain/host/sessions/rewindSnapshot";
import {
  listRunningTasks, listSubagentChildren, listSessionJobs, subagentHistory, promptSubagent, interruptSubagent, killTask, inspirationGenerate,
  type HarnessSubagentEntry, type HarnessJobView,
} from "../subagents/common/runtime";
import { pluginSnapshot, pluginEvents, pluginEventLogCursor, reportActivePluginTransaction, listActivePluginTransactions } from "../../../../code/electronMain/host/plugins/pluginState";
import { getStoredPluginState, listRendererPluginEntries, rendererPluginBootGraph, resolveRendererPluginModule } from "../../../../code/electronMain/host/plugins/pluginRuntime";
import {
  setPluginEnabled, reloadPlugin, reloadNinsorExtensions, updateExtensionPolicy, reloadNinsorRuntime, updatePluginConfig, resetPluginState, listPluginInventory,
} from "../../../../code/electronMain/host/plugins/pluginMutations";
import { sessionBaselines, sessionProjectionBaseline } from "../../../../code/electronMain/host/sessions/sessionProjection";
import { createToolRegistryStub, listAllNinsorSessions, persistedSessionPath } from "../../../../code/electronMain/host/plugins/ninsorAgentRuntimeFactories";
import { discoverRendererPluginManifest as discoverRendererPluginManifestImpl } from "../../../../code/electronMain/host/plugins/profile/rendererManifest";
import { startProfileWatchers as startProfileWatchersImpl } from "../../../../code/electronMain/host/plugins/profile/watchers";
import { setProfileNinsorResourcePaths, refreshMarketplaceNinsorResourcePaths, profileArtifactModuleUrl } from "../../../../code/electronMain/host/plugins/profile/resourcePaths";
import { profilePackages } from "../../../../code/electronMain/host/plugins/profile/unifiedPackages";
import { installDefaultNinsorPackages } from "../../../../code/electronMain/host/plugins/defaultNinsorPackageInstaller";
import { emitPluginEvent, pluginLifecycleQueue, pluginReadiness } from "../../../../code/electronMain/host/plugins/pluginEventBus";
import { mountConfiguredAgentPreset, selectAgentPreset } from "./agentPresetRuntime";
import { createSubagentResourceLoader } from "./presetHelpers";
import { configureNinsorExtensions, reportNinsorExtensionErrors } from "../../../../code/electronMain/host/plugins/ninsorAgentExtensionConfigure";
import { captureReloadableContextServices, restoreCapturedContextServices } from "./core/contextServicesSnapshot";
import { scheduleProfileReload, rollbackNinsorProfile } from "../../../../code/electronMain/host/plugins/profileReloadTransaction";
import { reconcileProfileArtifacts, discoverProfileRemoteContributions, discoverProfileTypertContributions } from "../../../../code/electronMain/host/plugins/profileArtifactReconciler";
import { newSession, ensureNewSession } from "../../../../code/electronMain/host/sessions/sessionSwap";
import * as ninsorAgentResources from "../../../../code/electronMain/host/ninsorAgent/ninsorAgentResources";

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

quitGateState.quitGateInstalled = true;
installQuitGate({
  listActiveTasks: listRunningTasks as () => HarnessTaskSnapshot[],
  killTask,
  dispose: dispose(enqueueLifecycle),
  getMainWindow: () => (getMainWindowViaBridge() as never) ?? null,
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

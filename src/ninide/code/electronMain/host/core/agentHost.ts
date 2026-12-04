/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { BrowserWindow } from "electron";
import { join } from "node:path";
import type { AgentSession, ToolDefinition } from "@earendil-works/pi-coding-agent";
import type { Model } from "@earendil-works/pi-ai";
import { agentHome } from "@ninide/storage";
import type { DefaultPiPackageResult, PluginStatus, RendererPluginManifestEntry } from "@ninide/plugin-host";
import { serializeRemoteContribution } from "@ninide/plugin-host";
import type { DeepSeekConnectionDispatchContext } from "../../deepseek/deepseekRuntime";
import { RemoteDispatcher } from "../../harness/remoteDispatch";
import { SessionAttachmentStore } from "../../session/sessionAttachments";
import { syncWorkbenchScope } from "../hostModules/permissions/workbenchScopeSync";
import { defaultAgentWorkspaceDir, isPathWithin, piHome, piSessionDir } from "../hostModules/core/hostPaths";
import { buildPluginLifecycleFacade } from "../hostModules/facade/pluginLifecycleFacade";
import { buildProfileFacade } from "../hostModules/facade/profileFacade";
import { buildSessionLifecycleFacade } from "../hostModules/facade/sessionLifecycleFacade";
import { buildSessionCapabilityWrappers } from "../hostModules/bootstrap/sessionCapabilityWrappers";
import { createDefaultAgentHostState } from "../hostModules/core/defaultState";
import { buildAgentHostFacade } from "../hostModules/bootstrap/buildAgentHostFacade";
import { registerLifecycleDefaultState, init, rebindSession, dispose, bindRendererEventEmitter, emitRendererEvent, telemetrySink, assistantMessageText, createTeamRunner, resolveUiRequest } from "../hostModules/bootstrap/lifecyclePublic";
import { quitGateState } from "../hostModules/bootstrap/installHostModules";
import { evaluateFilesystemCapabilityPolicy, DEFAULT_FILESYSTEM_POLICY, type FilesystemCapabilityPolicy } from "../hostModules/bootstrap/filesystemCapabilityPolicy";
import { installInitOrchestration } from "../hostModules/core/initOrchestration";
import { createHostRuntimeInitializer } from "../hostModules/core/hostRuntimeInit";
import { installQuitGate } from "../hostModules/lifecycle/quitGate";
import type { HarnessTaskSnapshot } from "../hostModules/lifecycle/quitTaskPolicy";
import type { AgentHostState, AgentHostEventHandler as EventHandler, PiToolRegistry } from "../hostModules/core/stateShape";
import { publicQueueItems } from "../hostModules/session/sessionQueueItems";
import { paginateHistoryEntries } from "../hostModules/session/pagination";
import { enqueueLifecycle, getInitialisationPromise } from "../hostModules/core/lifecycle";
import type { PiProfileSnapshot } from "../hostModules/profile/snapshot";
import {
  installModelConfig,
  installServerCatalog,
  getModelGovernancePolicy,
  syncServerModelsCatalog,
  readModelsConfig,
  saveProvider,
  saveModel,
  deleteModel,
  deleteProvider,
} from "../hostModules/modelsConfig";
import { deepSeekCordisSnapshot, deepSeekPiBridgeDescription, invokeDeepSeekCordis, invokeRemote } from "../hostModules/deepseek/bridge";
import { getHarnessSessionCursors, setHarnessSessionCursors, getHarnessResumeToken, setHarnessResumeToken, listCommands, listSkills, resourceInventory } from "../hostModules/core/harnessCursors";
import { reloadMcp, authorizeMcp, cancelMcpAuthorization, mcpStatus, mcpCapabilityGovernance } from "../hostModules/plugins/mcpRuntime";
import {
  remoteServiceContext, ensureTypertReady, listWorkspaces, createWorkspace, renameWorkspace, deleteWorkspace,
  insertWorkspaceBefore, insertWorkspaceSessionBefore, archiveWorkspaceSession, bindCurrentSessionToTenant,
} from "../hostModules/permissions/workbenchScope";
import { getSession, onEvent, onPluginEvent, prompt, promptContent, updateSessionQueue, readSessionAttachment, steer, followUp, abort } from "../hostModules/agent/agentPrompt";
import { setModel, setThinkingLevel, getModel, getModelRuntime, getCwd, authStatus, providerCatalog } from "../hostModules/agent/agentModel";
import { loadSession, sessionInfo, sessionUsage, sessionFileResult, rewindSession, renameSession, deleteSession, readPersistedSessionEntries } from "../hostModules/session/sessionStore";
import { listSessions, updateSessionMetadata, clearSessionMetadata, setSessionArchived, setAllArchived, setSessionExpert, setSessionPinned } from "../hostModules/session/sessionMetadata";
import { restoreSingleFileSnapshot, acceptFileSnapshots, listFileDecisions } from "../hostModules/session/rewindSnapshot";
import {
  listRunningTasks, listSubagentChildren, listSessionJobs, subagentHistory, promptSubagent, interruptSubagent, killTask, inspirationGenerate,
  type HarnessSubagentEntry, type HarnessJobView,
} from "../subagents/common/runtime";
import { pluginSnapshot, pluginEvents, pluginEventLogCursor, reportActivePluginTransaction, listActivePluginTransactions } from "../hostModules/plugins/pluginState";
import { getStoredPluginState, listRendererPluginEntries, rendererPluginBootGraph, resolveRendererPluginModule } from "../hostModules/plugins/pluginRuntime";
import {
  setPluginEnabled, reloadPlugin, reloadPiExtensions, updateExtensionPolicy, reloadPiRuntime, updatePluginConfig, resetPluginState, listPluginInventory,
} from "../hostModules/plugins/pluginMutations";
import { sessionBaselines, sessionProjectionBaseline } from "../hostModules/session/sessionProjection";
import { createToolRegistryStub, listAllPiSessions, persistedSessionPath } from "../hostModules/plugins/piRuntimeFactories";
import { discoverRendererPluginManifest as discoverRendererPluginManifestImpl } from "../hostModules/profile/rendererManifest";
import { startProfileWatchers as startProfileWatchersImpl } from "../hostModules/profile/watchers";
import { setProfilePiResourcePaths, refreshMarketplacePiResourcePaths, profileArtifactModuleUrl } from "../hostModules/profile/resourcePaths";
import { profilePackages } from "../hostModules/profile/unifiedPackages";
import { installDefaultPiPackages } from "../hostModules/plugins/defaultPiPackageInstaller";
import { emitPluginEvent, pluginLifecycleQueue, pluginReadiness } from "../hostModules/plugins/pluginEventBus";
import { mountConfiguredAgentPreset, selectAgentPreset } from "../hostModules/agent/agentPresetRuntime";
import { createSubagentResourceLoader } from "../hostModules/agent/presetHelpers";
import { configurePiExtensions, reportPiExtensionErrors } from "../hostModules/plugins/piExtensionConfigure";
import { captureReloadableContextServices, restoreCapturedContextServices } from "../hostModules/core/contextServicesSnapshot";
import { scheduleProfileReload, rollbackPiProfile } from "../hostModules/plugins/profileReloadTransaction";
import { reconcileProfileArtifacts, discoverProfileRemoteContributions, discoverProfileTypertContributions } from "../hostModules/plugins/profileArtifactReconciler";
import { newSession, ensureNewSession } from "../hostModules/session/sessionSwap";
import * as piResources from "../pi/piResources";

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

export type PiPromptContentPart =
  | { type: "text"; text: string }
  | { type: "image"; mediaType: string; data: string; name?: string };

export interface PiAgentRuntime {
  readonly tools: PiToolRegistry;
  getSession(sessionId?: string): AgentSession | null;
  getModel(): Model<any> | undefined;
  prompt(text: string): Promise<void>;
  abort(): Promise<void>;
  setModel(modelId: string): Promise<void>;
  onEvent(handler: EventHandler): () => void;
}

export type { AgentHostState, AgentSession, PiProfileSnapshot, HarnessSubagentEntry, HarnessJobView, FilesystemCapabilityPolicy };

export const state: AgentHostState = {
  ...createDefaultAgentHostState(),
  extensionsBound: null,
  toolRegistry: createToolRegistryStub(),
  remoteDispatcher: new RemoteDispatcher(() => []),
  attachmentStore: new SessionAttachmentStore(join(agentHome(), "ninide-attachments")),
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

const sessionCapabilityWrappers = buildSessionCapabilityWrappers({ state, piSessionDir });
installModelConfig({ state, piHome });
installServerCatalog({ state, piHome });

const invokeRemoteBound = (request: unknown) => invokeRemote({
  context: state.context as { get?: (key: string) => unknown } | null,
  remoteDispatcher: state.remoteDispatcher as never,
  remoteServiceContext,
  request,
});

export const agentHost = buildAgentHostFacade({
  getContext: () => state.context,
  listAgentPresets: (cwd?: string | null) => piResources.listAgentPresets(cwd ?? state.cwd),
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
  reloadPiExtensions,
  updateExtensionPolicy,
  reloadPiRuntime,
  updatePluginConfig,
  getStoredPluginState: () => getStoredPluginState(state),
  resetPluginState,
  getToolRegistry: () => state.toolRegistry,
  profilePackages,
  installDefaultPiPackages,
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
  deepSeekPiBridgeDescription,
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
  getMainWindow: () => BrowserWindow.getAllWindows()[0] ?? null,
});

export {
  piHome,
  isPathWithin,
  piSessionDir,
  publicQueueItems,
  paginateHistoryEntries,
  setProfilePiResourcePaths,
  refreshMarketplacePiResourcePaths,
  profileArtifactModuleUrl,
  listAllPiSessions,
  persistedSessionPath,
  captureReloadableContextServices,
  restoreCapturedContextServices,
  scheduleProfileReload,
  rollbackPiProfile,
  reconcileProfileArtifacts,
  discoverProfileRemoteContributions,
  discoverProfileTypertContributions,
  emitPluginEvent,
  pluginLifecycleQueue,
  mountConfiguredAgentPreset,
  selectAgentPreset,
  createSubagentResourceLoader,
  configurePiExtensions,
  reportPiExtensionErrors,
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
  installDefaultPiPackages,
  syncWorkbenchScope,
};

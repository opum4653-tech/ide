/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { InstallHostModuleDomainInput, InstallHostModuleDepsWithDomains } from "./installModules";
import { ensureDefaultNinsorPackages, type PluginStatus, type PluginBundle } from "@app/pluginHost";
import type { InitPipelineDeps } from "./initPipeline";
import { bootstrapSessionEventLog } from "./sessionEventBootstrap";
import { bootstrapModelRuntime } from "../providers/modelRuntime";
import { createJobsRegistry } from "./jobsRegistry";
import { wireContextServices } from "./wireContextServices";
import { wireForwardedEvents } from "./wireForwardedEvents";
import { setupProfileOptions } from "./profileOptionsSetup";
import { initProfile } from "./initProfile";
import { initPluginLoader } from "./initPluginLoader";
import { initDeepSeek } from "./initAgent";
import { initNinsorUserExtensions, type NinsorAgentUserExtensionLoadResult } from "../extensions/userExtensions";
import { computeActiveAdapterIds } from "./computeActiveAdapterIds";
import { injectSystemPromptSections } from "./injectSystemPromptSections";
import { initSession } from "./initSession";

import {
  prompt as promptImpl,
  steer as steerImpl,
  followUp as followUpImpl,
  abort as abortImpl,
} from "./agentPrompt";
import {
  getModel as getModelImpl,
  setModel as setModelImpl,
} from "../providers/agentModel";
import {
  loadSession as loadSessionImpl,
  listPersistedSessionHeaders as listPersistedSessionHeadersImpl,
  appendPersistedSessionEntries as appendPersistedSessionEntriesImpl,
  appendLifecycleSessionEntry as appendLifecycleSessionEntryImpl,
  persistNinsorSessionHeader as persistNinsorSessionHeaderImpl,
} from "../sessions/sessionStore";
import { listSessions as listSessionsImpl } from "../sessions/sessionMetadata";
import { listAllNinsorSessions as listAllNinsorSessionsImpl } from "../extensions/sessionFactories";
import {
  reserveDeepSeekPreparation as reserveDeepSeekPreparationImpl,
  reserveDeepSeekAgent as reserveDeepSeekAgentImpl,
  createDeepSeekAgent as createDeepSeekAgentImpl,
  resumeDeepSeekAgent as resumeDeepSeekAgentImpl,
} from "../extensions/bridge/agentBridge";
import { createTeamRunner as createTeamRunnerImpl } from "../subagents/orchestration/team";
import {
  listSubagentChildren as listSubagentChildrenImpl,
  listRunningTasks as listRunningTasksImpl,
  killTask as killTaskImpl,
} from "../subagents/common/runtime";
import { listCommands as listCommandsImpl } from "./streamCursors";
import { listPluginInventory as listPluginInventoryImpl } from "../extensions/pluginMutations";
import { syncMarketplaceNinsorExtensionStatuses as syncMarketplaceNinsorExtensionStatusesImpl } from "../extensions/profile/marketplaceStatus";
import {
  nativeNinsorResourcePaths as nativeNinsorResourcePathsImpl,
  refreshMarketplaceNinsorResourcePaths as refreshMarketplaceNinsorResourcePathsImpl,
  setProfileNinsorResourcePaths as setProfileNinsorResourcePathsImpl,
} from "../extensions/profile/resourcePaths";
import {
  createToolRegistry as createToolRegistryImpl,
  createNinsorRuntime as createNinsorRuntimeImpl,
  createNinsorSessionFacade as createNinsorSessionFacadeImpl,
} from "../extensions/sessionFactories";
import { refreshNinsorExtensions as refreshNinsorExtensionsImpl } from "../extensions/extensionRefresh";
import { startProfileWatchers as startProfileWatchersImpl } from "../extensions/profile/watchers";
import { profileResourceWatchPaths as profileResourceWatchPathsImpl } from "../extensions/profile/paths";
import { scheduleProfileReload as scheduleProfileReloadImpl } from "../extensions/profileReloadTransaction";
import { configureNinsorExtensions as configureNinsorExtensionsImpl } from "../extensions/extensionConfigure";
import { captureFileSnapshot as captureFileSnapshotImpl } from "../sessions/rewindSnapshot";
import { sessionPresetSelection as sessionPresetSelectionImpl } from "../extensions/presetHelpers";
import { publicQueueItems as publicQueueItemsImpl } from "../sessions/sessionQueueItems";
import { questionAnswer as questionAnswerImpl } from "./bridgeHelpers";

import { newSession as newSessionImpl } from "../sessions/sessionSwap";
import { mountConfiguredAgentPreset } from "../extensions/presetController";
import { reconcileProfileArtifacts } from "../extensions/profileArtifactReconciler";
import { describeCompatibilityAdapterCommandsMarkdown } from "../extensions/extensions";
import { createAppRpcUiContext } from "../extensions/rpcUiContext";
import { emitNinsorSessionEvent } from "../extensions/eventBridge";
import { remoteServiceContext, transitionDshGoal, listDshFileReferences } from "../permissions/workbenchScope";
import { eventNamespace, canonicalEventNamespace } from "../extensions/pluginEventBus";
import { appCapabilityPluginIndex } from "@app/bundleBase";
import * as ninsorAgentResources from "../extensions/extensionResources";

export interface InitPipelineClosures {
  state: AgentHostState;
  cwd: string;
  ninsorAgentHome: () => string;
  isPathWithin: (root: string, candidate: string) => boolean;
  ninsorAgentSessionDir: (cwd: string) => string;
  emitPluginEvent: (type: string, payload: unknown) => void;
  emitRendererEvent: (channel: string, payload: unknown) => void;
  ninsorAgentSessionRuntime: unknown;
  getMicrokernelHostDeps: () => InstallHostModuleDepsWithDomains;
  installMicrokernelHost: (deps: InstallHostModuleDomainInput) => void;
  appCorePlugin: unknown;
  baseUrl: string;
  reportNinsorExtensionErrors: (...args: any[]) => any;
  listPlugins: () => PluginStatus[];
}

import type { AgentHostState } from "./stateShape";
import type { Context } from "@app/cordis";
import type { ElectronHarnessPluginLoader } from "../extensions/profile/loader";

export interface InitPipelineOpts {
  sessionPath?: string;
}

export function buildInitPipelineDeps(
  closures: InitPipelineClosures,
  opts: InitPipelineOpts = {},
): InitPipelineDeps {
  return {
    state: closures.state,
    cwd: () => closures.cwd,
    ninsorAgentHome: closures.ninsorAgentHome,
    isPathWithin: closures.isPathWithin,
    ninsorAgentSessionDir: closures.ninsorAgentSessionDir,
    emitPluginEvent: closures.emitPluginEvent,
    emitRendererEvent: closures.emitRendererEvent,
    getMicrokernelHostDeps: closures.getMicrokernelHostDeps,
    installMicrokernelHost: closures.installMicrokernelHost,
    bootstrapSessionEventLog,
    bootstrapModelRuntime,
    createToolRegistry: createToolRegistryImpl,
    createNinsorRuntime: createNinsorRuntimeImpl,
    createNinsorSessionFacade: createNinsorSessionFacadeImpl,
    refreshNinsorExtensions: refreshNinsorExtensionsImpl,
    createJobsRegistry,
    wireContextServices,
    wireForwardedEvents,
    setupProfileOptions,
    ensureDefaultNinsorPackages,
    initProfile,
    initPluginLoader,
    initDeepSeek: (deps: { state: AgentHostState; context: Context; loader: ElectronHarnessPluginLoader; profileBundle: PluginBundle | undefined; baseUrl: string; emitPluginEvent: (type: string, payload: unknown) => void }) =>
      initDeepSeek(deps),

    initNinsorUserExtensions: (deps: { state: AgentHostState; cwd: string; emitPluginEvent: (type: string, payload: unknown) => void }): Promise<NinsorAgentUserExtensionLoadResult> =>
      initNinsorUserExtensions(deps),
    computeActiveAdapterIds,
    injectSystemPromptSections,
    initSession,
    prompt: promptImpl,
    steer: steerImpl,
    followUp: followUpImpl,
    abort: abortImpl,
    getModel: getModelImpl,
    setModel: setModelImpl,
    newSession: newSessionImpl,
    loadSession: loadSessionImpl,
    listSessions: listSessionsImpl,
    listAllNinsorSessions: listAllNinsorSessionsImpl,
    listPersistedSessionHeadersImpl,
    appendPersistedSessionEntriesImpl,
    appendLifecycleSessionEntryImpl,
    reserveDeepSeekPreparation: reserveDeepSeekPreparationImpl,
    reserveDeepSeekAgent: reserveDeepSeekAgentImpl,
    createDeepSeekAgent: createDeepSeekAgentImpl,
    resumeDeepSeekAgent: resumeDeepSeekAgentImpl,
    createTeamRunner: createTeamRunnerImpl,
    appCorePlugin: closures.appCorePlugin,
    listSubagentChildren: listSubagentChildrenImpl,
    listCommands: listCommandsImpl,
    listPluginInventory: listPluginInventoryImpl,
    listPlugins: closures.listPlugins,
    listDshFileReferences,
    listRunningTasks: listRunningTasksImpl,
    killTask: killTaskImpl,
    remoteServiceContext,
    transitionDshGoal,
    appCapabilityPluginIndex,
    baseUrl: closures.baseUrl,
    describeCompatibilityAdapterCommandsMarkdown,
    emitNinsorSessionEvent,
    captureFileSnapshot: captureFileSnapshotImpl,
    sessionPresetSelection: sessionPresetSelectionImpl,
    mountConfiguredAgentPreset,
    startProfileWatchers: () => startProfileWatchersImpl(closures.state, scheduleProfileReloadImpl, () => profileResourceWatchPathsImpl(closures.state.profileOptions, closures.state.profilePackagePaths, closures.ninsorAgentHome)),
    refreshMarketplaceNinsorResourcePaths: refreshMarketplaceNinsorResourcePathsImpl,
    configureNinsorExtensions: configureNinsorExtensionsImpl,
    reportNinsorExtensionErrors: closures.reportNinsorExtensionErrors,

    syncMarketplaceNinsorExtensionStatuses: ((...args: unknown[]) => (syncMarketplaceNinsorExtensionStatusesImpl as (...a: unknown[]) => unknown)(...(args as Parameters<typeof syncMarketplaceNinsorExtensionStatusesImpl>))),
    nativeNinsorResourcePaths: nativeNinsorResourcePathsImpl,
    persistNinsorSessionHeaderImpl,
    ninsorAgentSessionRuntime: closures.ninsorAgentSessionRuntime,
    publicQueueItems: publicQueueItemsImpl,
    eventNamespace,
    canonicalEventNamespace,
    createAppRpcUiContext,
    questionAnswer: questionAnswerImpl,
    ninsorAgentResources,
    refreshNinsorExtensionsFn: refreshNinsorExtensionsImpl,
    sessionPath: opts.sessionPath,
    setProfileNinsorResourcePaths: setProfileNinsorResourcePathsImpl,
    reconcileProfileArtifacts,
    emitPluginReadyEvent: (payload: { count: number }) => closures.emitPluginEvent("plugin/ready", payload),
  } as unknown as InitPipelineDeps;
}

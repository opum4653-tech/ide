/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { InstallHostModuleDomainInput, InstallHostModuleDepsWithDomains } from "./installHostModules";
import { ensureDefaultPiPackages, type PluginStatus, type PluginBundle } from "@ninide/plugin-host";
import type { InitPipelineDeps } from "./initPipeline";
import { bootstrapSessionEventLog } from "./sessionEventLog";
import { bootstrapModelRuntime } from "./modelRuntime";
import { createJobsRegistry } from "./jobsRegistry";
import { wireContextServices } from "./wireContextServices";
import { wireDshServices } from "./wireDshServices";
import { wireForwardedEvents } from "./wireForwardedEvents";
import { setupProfileOptions } from "./profileOptionsSetup";
import { initProfile } from "./initProfile";
import { initPluginLoader } from "./initPluginLoader";
import { initDeepSeek } from "./initDeepseek";
import { initPiUserExtensions, type PiUserExtensionLoadResult } from "./initPiUserExtensions";
import { initPiDshCoreExtensions, type PiDshCoreExtensionLoadResult } from "./initPiDshCoreExtensions";
import { computeActiveAdapterIds } from "./computeActiveAdapterIds";
import { injectSystemPromptSections } from "./injectSystemPromptSections";
import { initSession } from "./initSession";

import {
  prompt as promptImpl,
  steer as steerImpl,
  followUp as followUpImpl,
  abort as abortImpl,
} from "../mainAgent/agentPrompt";
import {
  getModel as getModelImpl,
  setModel as setModelImpl,
} from "../mainAgent/agentModel";
import {
  loadSession as loadSessionImpl,
  listPersistedSessionHeaders as listPersistedSessionHeadersImpl,
  appendPersistedSessionEntries as appendPersistedSessionEntriesImpl,
  appendLifecycleSessionEntry as appendLifecycleSessionEntryImpl,
  persistPiSessionHeader as persistPiSessionHeaderImpl,
} from "../sessions/sessionStore";
import { listSessions as listSessionsImpl } from "../sessions/sessionMetadata";
import { listAllPiSessions as listAllPiSessionsImpl } from "../plugins/piRuntimeFactories";
import {
  reserveDeepSeekPreparation as reserveDeepSeekPreparationImpl,
  reserveDeepSeekAgent as reserveDeepSeekAgentImpl,
  createDeepSeekAgent as createDeepSeekAgentImpl,
  resumeDeepSeekAgent as resumeDeepSeekAgentImpl,
} from "../providers/deepseek/agentRuntime";
import { createTeamRunner as createTeamRunnerImpl } from "../subagents/orchestration/team";
import {
  listSubagentChildren as listSubagentChildrenImpl,
  listRunningTasks as listRunningTasksImpl,
  killTask as killTaskImpl,
} from "../subagents/common/runtime";
import { listCommands as listCommandsImpl } from "../mainAgent/core/harnessCursors";
import { listPluginInventory as listPluginInventoryImpl } from "../plugins/pluginMutations";
import { syncMarketplacePiExtensionStatuses as syncMarketplacePiExtensionStatusesImpl } from "../plugins/profile/marketplaceStatus";
import {
  nativePiResourcePaths as nativePiResourcePathsImpl,
  refreshMarketplacePiResourcePaths as refreshMarketplacePiResourcePathsImpl,
  setProfilePiResourcePaths as setProfilePiResourcePathsImpl,
} from "../plugins/profile/resourcePaths";
import {
  createToolRegistry as createToolRegistryImpl,
  createPiRuntime as createPiRuntimeImpl,
  createPiSessionFacade as createPiSessionFacadeImpl,
} from "../plugins/piRuntimeFactories";
import { refreshPiExtensions as refreshPiExtensionsImpl } from "../plugins/piRuntimeRefresh";
import { startProfileWatchers as startProfileWatchersImpl } from "../plugins/profile/watchers";
import { profileResourceWatchPaths as profileResourceWatchPathsImpl } from "../plugins/profile/paths";
import { scheduleProfileReload as scheduleProfileReloadImpl } from "../plugins/profileReloadTransaction";
import { configurePiExtensions as configurePiExtensionsImpl } from "../plugins/piExtensionConfigure";
import { captureFileSnapshot as captureFileSnapshotImpl } from "../sessions/rewindSnapshot";
import { sessionPresetSelection as sessionPresetSelectionImpl } from "../mainAgent/presetHelpers";
import { publicQueueItems as publicQueueItemsImpl } from "../sessions/sessionQueueItems";
import { questionAnswer as questionAnswerImpl } from "../mainAgent/core/dshBridgeHelpers";

import { newSession as newSessionImpl } from "../sessions/sessionSwap";
import { mountConfiguredAgentPreset } from "../mainAgent/agentPresetRuntime";
import { reconcileProfileArtifacts } from "../plugins/profileArtifactReconciler";
import { describeCompatibilityAdapterCommandsMarkdown } from "../../pi/piExtensions";
import { createNinIDERpcUiContext } from "../../pi/piRpcUiContext";
import { emitPiSessionEvent } from "../../pi/piEventBridge";
import { remoteServiceContext, transitionDshGoal, listDshFileReferences } from "../permissions/workbenchScope";
import { eventNamespace, canonicalEventNamespace } from "../plugins/pluginEventBus";
import { ninIDECapabilityPluginIndex } from "@ninide/bundle-base";
import * as piResources from "../../pi/piResources";

export interface InitPipelineClosures {
  state: AgentHostState;
  cwd: string;
  piHome: () => string;
  isPathWithin: (root: string, candidate: string) => boolean;
  piSessionDir: (cwd: string) => string;
  emitPluginEvent: (type: string, payload: unknown) => void;
  emitRendererEvent: (channel: string, payload: unknown) => void;
  piSessionRuntime: unknown;
  getMicrokernelHostDeps: () => InstallHostModuleDepsWithDomains;
  installMicrokernelHost: (deps: InstallHostModuleDomainInput) => void;
  ninIDECorePlugin: unknown;
  baseUrl: string;
  reportPiExtensionErrors: (...args: any[]) => any;
  listPlugins: () => PluginStatus[];
}

import type { AgentHostState } from "../mainAgent/core/stateShape";
import type { Context } from "@ninide/cordis";
import type { ElectronHarnessPluginLoader } from "../plugins/profile/loader";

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
    piHome: closures.piHome,
    isPathWithin: closures.isPathWithin,
    piSessionDir: closures.piSessionDir,
    emitPluginEvent: closures.emitPluginEvent,
    emitRendererEvent: closures.emitRendererEvent,
    getMicrokernelHostDeps: closures.getMicrokernelHostDeps,
    installMicrokernelHost: closures.installMicrokernelHost,
    bootstrapSessionEventLog,
    bootstrapModelRuntime,
    createToolRegistry: createToolRegistryImpl,
    createPiRuntime: createPiRuntimeImpl,
    createPiSessionFacade: createPiSessionFacadeImpl,
    refreshPiExtensions: refreshPiExtensionsImpl,
    createJobsRegistry,
    wireContextServices,
    wireDshServices,
    wireForwardedEvents,
    setupProfileOptions,
    ensureDefaultPiPackages,
    initProfile,
    initPluginLoader,
    initDeepSeek: (deps: { state: AgentHostState; context: Context; loader: ElectronHarnessPluginLoader; profileBundle: PluginBundle | undefined; baseUrl: string; emitPluginEvent: (type: string, payload: unknown) => void }) =>
      initDeepSeek(deps),

    initPiUserExtensions: (deps: { state: AgentHostState; cwd: string; emitPluginEvent: (type: string, payload: unknown) => void }): Promise<PiUserExtensionLoadResult> =>
      initPiUserExtensions(deps),

    initPiDshCoreExtensions: (deps: { state: AgentHostState; cwd: string; emitPluginEvent: (type: string, payload: unknown) => void; dshCorePaths: readonly string[] }): Promise<PiDshCoreExtensionLoadResult> =>
      initPiDshCoreExtensions(deps),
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
    listAllPiSessions: listAllPiSessionsImpl,
    listPersistedSessionHeadersImpl,
    appendPersistedSessionEntriesImpl,
    appendLifecycleSessionEntryImpl,
    reserveDeepSeekPreparation: reserveDeepSeekPreparationImpl,
    reserveDeepSeekAgent: reserveDeepSeekAgentImpl,
    createDeepSeekAgent: createDeepSeekAgentImpl,
    resumeDeepSeekAgent: resumeDeepSeekAgentImpl,
    createTeamRunner: createTeamRunnerImpl,
    ninIDECorePlugin: closures.ninIDECorePlugin,
    listSubagentChildren: listSubagentChildrenImpl,
    listCommands: listCommandsImpl,
    listPluginInventory: listPluginInventoryImpl,
    listPlugins: closures.listPlugins,
    listDshFileReferences,
    listRunningTasks: listRunningTasksImpl,
    killTask: killTaskImpl,
    remoteServiceContext,
    transitionDshGoal,
    ninIDECapabilityPluginIndex,
    baseUrl: closures.baseUrl,
    describeCompatibilityAdapterCommandsMarkdown,
    emitPiSessionEvent,
    captureFileSnapshot: captureFileSnapshotImpl,
    sessionPresetSelection: sessionPresetSelectionImpl,
    mountConfiguredAgentPreset,
    startProfileWatchers: () => startProfileWatchersImpl(closures.state, scheduleProfileReloadImpl, () => profileResourceWatchPathsImpl(closures.state.profileOptions, closures.state.profilePackagePaths, closures.piHome)),
    refreshMarketplacePiResourcePaths: refreshMarketplacePiResourcePathsImpl,
    configurePiExtensions: configurePiExtensionsImpl,
    reportPiExtensionErrors: closures.reportPiExtensionErrors,

    syncMarketplacePiExtensionStatuses: ((...args: unknown[]) => (syncMarketplacePiExtensionStatusesImpl as (...a: unknown[]) => unknown)(...(args as Parameters<typeof syncMarketplacePiExtensionStatusesImpl>))),
    nativePiResourcePaths: nativePiResourcePathsImpl,
    persistPiSessionHeaderImpl,
    piSessionRuntime: closures.piSessionRuntime,
    publicQueueItems: publicQueueItemsImpl,
    eventNamespace,
    canonicalEventNamespace,
    createNinIDERpcUiContext,
    questionAnswer: questionAnswerImpl,
    piResources,
    refreshPiExtensionsFn: refreshPiExtensionsImpl,
    sessionPath: opts.sessionPath,
    setProfilePiResourcePaths: setProfilePiResourcePathsImpl,
    reconcileProfileArtifacts,
    emitPluginReadyEvent: (payload: { count: number }) => closures.emitPluginEvent("plugin/ready", payload),
  } as unknown as InitPipelineDeps;
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createGenerationGate, composePluginPatches, materializeAppProfile, type PluginStatus } from "@app/pluginHost";
import { createAppProfile } from "@app/bundleBase";
import { workspaceRegistry } from "../../../../../code/electronMain/host/permissions/workbenchScope";
import * as appCorePlugin from "../../../../../code/electronMain/host/core/corePlugin";
import { createTaskAwareTool } from "../../../../../code/electronMain/host/core/taskAwareTool";
import { disposeActiveHookProcesses, drainActiveHookProcesses, runHookPoint } from "../../../../../code/electronMain/host/core/agentHooks";
import { agentPermissionBridge } from "../../../../../code/electronMain/host/bridges/agentPermissionBridge";
import { sessionHasConversation } from "../../../../../code/electronMain/host/presets/agentPresetSelection";
import { createAppRpcUiContext } from "../../../../../code/electronMain/host/ninsorAgent/ninsorAgentRpcUiContext";
import { toModuleUrl } from "../../../../../code/electronMain/host/workspace/profileArtifactResolution";
import { NinsorAgentRuntimeCoordinator } from "../../../../../code/electronMain/host/ninsorAgent/ninsorAgentRuntimeCoordinator";
import { NinsorAgentSessionRuntime } from "../../../../../code/electronMain/host/ninsorAgent/ninsorAgentSessionRuntime";
import type { AgentHostState } from "./stateShape";
import { defaultAgentWorkspaceDir, isPathWithin, ninsorAgentHome, ninsorAgentSessionDir } from "./hostPaths";
import { disposeInternal } from "./disposeInternal";
import { runInitPipeline } from "../../../../../code/electronMain/host/composition/initPipeline";
import { buildInitPipelineDeps } from "../../../../../code/electronMain/host/composition/initPipelineBuilder";
import { installMicrokernelHost } from "../../../../../code/electronMain/host/composition/microkernelHost";
import { installHostModules, type InstallHostModuleDepsWithDomains } from "../../../../../code/electronMain/host/composition/installHostModules";
import { buildInstallHostModuleDeps } from "../../../../../code/electronMain/host/composition/installHostModulesDeps";
import { provideRpcUiContext } from "../../../../../code/electronMain/host/composition/provideRpcUiContext";
import { init, rebindSession, dispose, emitRendererEvent } from "../../../../../code/electronMain/host/composition/lifecyclePublic";
import { canonicalEventNamespace, emitPluginEvent, eventNamespace, pluginLifecycleQueue } from "../../../../../code/electronMain/host/plugins/pluginEventBus";
import { enqueueLifecycle } from "./lifecycle";
import { readModelsConfig } from "../../../../../code/electronMain/host/providers";
import { publicQueueItems } from "../../../../../code/electronMain/host/sessions/sessionQueueItems";
import { mcpStatus, reloadMcp } from "../../../../../code/electronMain/host/plugins/mcpRuntime";
import { prompt as promptImpl, abort as abortImpl, promptContent as promptContentImpl, onEvent as onEventImpl } from "../agentPrompt";
import { setModel as setModelImpl, getModel as getModelImpl, setThinkingLevel as setThinkingLevelImpl } from "../agentModel";
import { getSession as getSessionImpl } from "../agentPrompt";
import { persistNinsorSessionHeader as persistNinsorSessionHeaderImpl } from "../../../../../code/electronMain/host/sessions/sessionStore";
import { listSessions as listSessionsImpl } from "../../../../../code/electronMain/host/sessions/sessionMetadata";
import { listSubagentChildren as listSubagentChildrenImpl, promptSubagent as promptSubagentImpl, interruptSubagent as interruptSubagentImpl } from "../../subagents/common/runtime";
import { ensureContinuableSubagent as ensureContinuableSubagentImpl } from "../../../../../code/electronMain/host/providers/deepseek/agentRuntime";
import { captureNinsorProfileSnapshot, restoreNinsorProfileSnapshot } from "../../../../../code/electronMain/host/plugins/profile/snapshot";
import { captureDeepSeekCapabilityServices, restoreDeepSeekCapabilityServices } from "../../../../../code/electronMain/host/permissions/workbenchScope";
import { syncDeepSeekCordisRuntime, deepSeekCoreRuntimeEntries } from "../../../../../code/electronMain/host/providers/deepseek/cordisRuntime";
import { syncMarketplaceNinsorExtensionStatuses } from "../../../../../code/electronMain/host/plugins/profile/marketplaceStatus";
import { readOverridePatches } from "../../../../../code/electronMain/host/plugins/profile/overridePatches";
import { runtimeProfileBundle } from "../../../../../code/electronMain/host/plugins/profile/bundles";
import { reconcileProfileArtifacts } from "../../../../../code/electronMain/host/plugins/profileArtifactReconciler";
import { configureNinsorExtensions, reportNinsorExtensionErrors } from "../../../../../code/electronMain/host/plugins/ninsorAgentExtensionConfigure";
import { captureReloadableContextServices, restoreCapturedContextServices } from "./contextServicesSnapshot";
import { rollbackNinsorProfile, scheduleProfileReload } from "../../../../../code/electronMain/host/plugins/profileReloadTransaction";
import { artifactPackageJsonByName } from "../../../../../code/electronMain/host/plugins/profile/paths";
import { discoverProfileRemoteContributionsImpl } from "../../../../../code/electronMain/host/plugins/profile/remoteContributions";
import { discoverRendererPluginManifest as discoverRendererPluginManifestImpl } from "../../../../../code/electronMain/host/plugins/profile/rendererManifest";
import { disposeProfileTypertRegistrations } from "../../../../../code/electronMain/host/plugins/profile/contributionsPure";
import { profilePackages as profilePackagesImpl } from "../../../../../code/electronMain/host/plugins/profile/unifiedPackages";
import { refreshMarketplaceNinsorResourcePaths, setProfileNinsorResourcePaths, profileArtifactModuleUrl } from "../../../../../code/electronMain/host/plugins/profile/resourcePaths";
import { startProfileWatchers as startProfileWatchersImpl, stopProfileWatchers } from "../../../../../code/electronMain/host/plugins/profile/watchers";
import { requestHookPermission } from "../../../../../code/electronMain/host/permissions/hookPermission";
import { setMarketplaceRuntimeHooks } from "../../tools/ide/marketplace";
import { createNinsorToolExtension, createSubagentResourceLoader, sessionPresetSelection } from "../presetHelpers";
import { questionAnswer } from "./dshBridgeHelpers";
import { listAllNinsorSessions, persistedSessionPath } from "../../../../../code/electronMain/host/plugins/ninsorAgentRuntimeFactories";

export interface AgentHostRuntimeInitDeps {
  state: AgentHostState;
  lifecycleAppendQueues: Map<string, Promise<void>>;
  listPlugins: () => PluginStatus[];
  modelFacingPresetTools: () => import("@earendil-works/pi-coding-agent").ToolDefinition[];
  profileResourceWatchPaths: () => string[];
}

export function createHostRuntimeInitializer(deps: AgentHostRuntimeInitDeps) {
  const { state, lifecycleAppendQueues, listPlugins, modelFacingPresetTools, profileResourceWatchPaths } = deps;

  const ninsorAgentSessionRuntime = new NinsorAgentSessionRuntime();
  state.resolveSession = (sessionId?: string) => ninsorAgentSessionRuntime.getSession(sessionId);
  state.setSessionBusy = (sessionId: string, busy: boolean) => ninsorAgentSessionRuntime.setBusy(sessionId, busy);
  state.hasBusySession = () => ninsorAgentSessionRuntime.hasBusySession();

  const ninsorAgentRuntimeCoordinator = new NinsorAgentRuntimeCoordinator({
    getSession: () => ninsorAgentSessionRuntime.session,
    getResourceLoader: () => state.ninsorAgentResourceLoader,
    generationGate: createGenerationGate(),
    onReload: (generation, reason) => {
      const previousGeneration = state.ninsorAgentGeneration;
      state.ninsorAgentGeneration = generation;
      for (const [requestId, request] of state.pendingUiRequests) {
        if (request.generation !== undefined && request.generation !== generation) {
          state.pendingUiRequests.delete(requestId);
          request.resolve(undefined);
          emitRendererEvent("pi://request-resolved", {
            kind: request.kind,
            requestId,
            sessionId: request.sessionId,
            cancelled: true,
          });
          emitPluginEvent("pi/ui-request-cancelled", {
            requestId,
            sessionId: request.sessionId,
            previousGeneration,
            generation,
            reason: reason ?? "pi-reload",
            diagnostic: "stale-generation",
          });
        }
      }
    },
    onReloadError: (error, reason) => {
      emitPluginEvent("pi/reload-failed", {
        reason: reason ?? "pi-reload",
        error: String(error),
        generation: state.ninsorAgentGeneration,
        diagnostic: "reload-failed",
      });
    },
  });

  const isCurrentSessionPath = (sessionPath: string | undefined, cwd: string | undefined): boolean => {
    if (!sessionPath || !state.session || (cwd && cwd !== state.cwd)) return false;
    return state.session.sessionManager.getSessionFile() === sessionPath;
  };

  let initializeInFlight: Promise<void> | null = null;
  const initialize = async (opts?: { cwd?: string; sessionPath?: string; force?: boolean }): Promise<void> => {
    while (initializeInFlight) {
      try { await initializeInFlight; } catch { }
    }
    let releaseInFlight!: () => void;
    initializeInFlight = new Promise<void>((resolvePromise) => { releaseInFlight = resolvePromise; });
    try {
      if (
        !opts?.force
        && state.session
        && (!opts?.cwd || opts.cwd === state.cwd)
        && (!opts?.sessionPath || isCurrentSessionPath(opts.sessionPath, opts.cwd))
      ) {
        return;
      }
      if (state.session && !ninsorAgentSessionRuntime.hasBusySession()) await disposeInternal();
      const cwd = opts?.cwd ?? defaultAgentWorkspaceDir();
      await runInitPipeline(buildInitPipelineDeps({
        state,
        cwd,
        ninsorAgentHome,
        isPathWithin,
        ninsorAgentSessionDir,
        emitPluginEvent,
        emitRendererEvent,
        ninsorAgentSessionRuntime,
        installMicrokernelHost: (hostDeps) => installMicrokernelHost(state, hostDeps),
        getMicrokernelHostDeps: buildMicrokernelHostDeps,
        appCorePlugin,
        baseUrl: import.meta.url,
        reportNinsorExtensionErrors,
        listPlugins,
      }, { sessionPath: opts?.sessionPath }));
    } finally {
      releaseInFlight();
      initializeInFlight = null;
    }
  };

  const installMicrokernelDepsClosures = {
    state,
    ninsorAgentHome,
    isPathWithin,
    ninsorAgentSessionDir,
    toModuleUrl,
    emitPluginEvent,
    emitRendererEvent,
    listAllNinsorSessions,
    persistedSessionPath,
    enqueueLifecycle,
    lifecycleAppendQueues,
    initialize,
    rebindSession,
    dispose: dispose(enqueueLifecycle),
    ninsorAgentRuntimeCoordinator,
    ninsorAgentSessionRuntime,
    publicQueueItems,
    workspaceRegistry,
    readModelsConfig,
    canonicalEventNamespace,
    eventNamespace,
    createSubagentResourceLoader,
    createTaskAwareTool,
    modelFacingPresetTools,
    runHookPoint,
    profileArtifactModuleUrl,
    profilePackages: profilePackagesImpl,
    pluginLifecycleQueue,
    setProfileNinsorResourcePaths,
    refreshMarketplaceNinsorResourcePaths,
    sessionPresetSelection,
    provideRpcUiContext,
    questionAnswer,
    createAppRpcUiContext,
    requestHookPermission,
    createNinsorToolExtension,
    sessionHasConversation,
    captureNinsorProfileSnapshot,
    restoreNinsorProfileSnapshot,
    captureDeepSeekCapabilityServices,
    restoreDeepSeekCapabilityServices,
    materializeAppProfile,
    createAppProfile,
    composePluginPatches,
    syncDeepSeekCordisRuntime,
    deepSeekCoreRuntimeEntries,
    reloadMcp: () => reloadMcp(state),
    syncMarketplaceNinsorExtensionStatusesImpl: syncMarketplaceNinsorExtensionStatuses,
    startProfileWatchers: () => startProfileWatchersImpl(state, () => scheduleProfileReload(), () => profileResourceWatchPaths()),
    readOverridePatches,
    runtimeProfileBundle,
    reconcileProfileArtifacts,
    configureNinsorExtensionsImpl: configureNinsorExtensions,
    reportNinsorExtensionErrors,
    captureReloadableContextServices,
    restoreCapturedContextServices,
    rollbackNinsorProfile,
    scheduleProfileReload,
    artifactPackageJsonByName,
    discoverRendererPluginManifest: () => discoverRendererPluginManifestImpl(state, profileArtifactModuleUrl),
    discoverRemoteManifest: () => discoverProfileRemoteContributionsImpl(state, profileArtifactModuleUrl),
    promptImpl,
    abortImpl,
    listSessionsImpl,
    listSubagentChildrenImpl,
    promptSubagentImpl,
    interruptSubagentImpl,
    ensureContinuableSubagentImpl,
    setModel: setModelImpl,
    getSession: getSessionImpl,
    getModel: getModelImpl,
    setThinkingLevel: setThinkingLevelImpl,
    promptContent: promptContentImpl,
    onEvent: onEventImpl,
    prompt: promptImpl,
    abort: abortImpl,
    persistNinsorSessionHeaderImpl,
    stopProfileWatchers: () => stopProfileWatchers(state),
    disposeProfileTypertRegistrations,
    disposeActiveHookProcesses,
    drainActiveHookProcesses,
    permissionBridge: agentPermissionBridge,
  };

  function buildMicrokernelHostDeps(): InstallHostModuleDepsWithDomains {
    return buildInstallHostModuleDeps(installMicrokernelDepsClosures);
  }

  queueMicrotask(() => {
    setMarketplaceRuntimeHooks({
      reloadMcp: () => reloadMcp(state),
      refreshResources: () => refreshMarketplaceNinsorResourcePaths(),
      mcpStatus: () => mcpStatus(state),
      requestPermission: (title, message, req) => requestHookPermission(title, message, req),
    });
    const built = buildMicrokernelHostDeps();
    installHostModules(state, {
      profile: built.profile,
      session: built.session,
      plugin: built.plugin,
      runtime: built.runtime,
      state,
    });
  });

  return { initialize, ninsorAgentSessionRuntime, ninsorAgentRuntimeCoordinator };
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createGenerationGate, composePluginPatches, materializeAppProfile, type PluginStatus } from "@app/pluginHost";
import { createAppProfile } from "@app/bundleBase";
import { workspaceRegistry } from "../permissions/workbenchScope";
import * as appCorePlugin from "./corePlugin";
import { createTaskAwareTool } from "../tools/taskAwareTool";
import { disposeActiveHookProcesses, drainActiveHookProcesses, runHookPoint } from "../tools/agentHooks";
import { agentPermissionBridge } from "../permissions/agentPermissionBridge";
import { sessionHasConversation } from "../extensions/agentPresetSelection";
import { createAppRpcUiContext } from "../extensions/rpcUiContext";
import { toModuleUrl } from "../resources/profileArtifactResolution";
import { NinsorAgentRuntimeCoordinator } from "../extensions/extensionCoordinator";
import { NinsorAgentSessionRuntime } from "../sessions/sessionLifecycle";
import type { AgentHostState } from "./stateShape";
import { defaultAgentWorkspaceDir, isPathWithin, ninsorAgentHome, ninsorAgentSessionDir } from "./agentPaths";
import { disposeInternal } from "./disposeInternal";
import { runInitPipeline } from "./initPipeline";
import { buildInitPipelineDeps } from "./initPipelineBuilder";
import { installMicrokernelHost } from "./microkernelHost";
import { installHostModules, type InstallHostModuleDepsWithDomains } from "./installModules";
import { buildInstallHostModuleDeps } from "./moduleWiring";
import { provideRpcUiContext } from "./provideRpcUiContext";
import { init, rebindSession, dispose, emitRendererEvent } from "./lifecyclePublic";
import { canonicalEventNamespace, emitPluginEvent, eventNamespace, pluginLifecycleQueue } from "../extensions/pluginEventBus";
import { enqueueLifecycle } from "./lifecycle";
import { readModelsConfig } from "../providers";
import { publicQueueItems } from "../sessions/sessionQueueItems";
import { mcpStatus, reloadMcp } from "../extensions/mcpService";
import { prompt as promptImpl, abort as abortImpl, promptContent as promptContentImpl, onEvent as onEventImpl } from "./agentPrompt";
import { setModel as setModelImpl, getModel as getModelImpl, setThinkingLevel as setThinkingLevelImpl } from "../providers/agentModel";
import { getSession as getSessionImpl } from "./agentPrompt";
import { persistNinsorSessionHeader as persistNinsorSessionHeaderImpl } from "../sessions/sessionStore";
import { listSessions as listSessionsImpl } from "../sessions/sessionMetadata";
import { listSubagentChildren as listSubagentChildrenImpl, promptSubagent as promptSubagentImpl, interruptSubagent as interruptSubagentImpl } from "../subagents/common/runtime";
import { ensureContinuableSubagent as ensureContinuableSubagentImpl } from "../extensions/bridge/agentBridge";
import { captureNinsorProfileSnapshot, restoreNinsorProfileSnapshot } from "../extensions/profile/snapshot";
import { captureDeepSeekCapabilityServices, restoreDeepSeekCapabilityServices } from "../permissions/workbenchScope";
import { syncDeepSeekCordisRuntime, deepSeekCoreRuntimeEntries } from "../extensions/bridge/cordisService";
import { syncMarketplaceNinsorExtensionStatuses } from "../extensions/profile/marketplaceStatus";
import { readOverridePatches } from "../extensions/profile/overridePatches";
import { runtimeProfileBundle } from "../extensions/profile/bundles";
import { reconcileProfileArtifacts } from "../extensions/profileArtifactReconciler";
import { configureNinsorExtensions, reportNinsorExtensionErrors } from "../extensions/extensionConfigure";
import { captureReloadableContextServices, restoreCapturedContextServices } from "./contextServicesSnapshot";
import { rollbackNinsorProfile, scheduleProfileReload } from "../extensions/profileReloadTransaction";
import { artifactPackageJsonByName } from "../extensions/profile/paths";
import { discoverProfileRemoteContributionsImpl } from "../extensions/profile/remoteContributions";
import { discoverRendererPluginManifest as discoverRendererPluginManifestImpl } from "../extensions/profile/rendererManifest";
import { disposeProfileTypertRegistrations } from "../extensions/profile/contributionsPure";
import { profilePackages as profilePackagesImpl } from "../extensions/profile/unifiedPackages";
import { refreshMarketplaceNinsorResourcePaths, setProfileNinsorResourcePaths, profileArtifactModuleUrl } from "../extensions/profile/resourcePaths";
import { startProfileWatchers as startProfileWatchersImpl, stopProfileWatchers } from "../extensions/profile/watchers";
import { requestHookPermission } from "../permissions/hookPermission";
import { setMarketplaceRuntimeHooks } from "../tools/ide/marketplace";
import { createNinsorToolExtension, createSubagentResourceLoader, sessionPresetSelection } from "../extensions/presetHelpers";
import { questionAnswer } from "./bridgeHelpers";
import { listAllNinsorSessions, persistedSessionPath } from "../extensions/sessionFactories";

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

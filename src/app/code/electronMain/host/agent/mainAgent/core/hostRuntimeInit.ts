/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createGenerationGate, composePluginPatches, materializeAppProfile, type PluginStatus } from "@app/plugin-host";
import { createAppProfile } from "@app/bundle-base";
import { workspaceRegistry } from "../../permissions/workbenchScope";
import * as appCorePlugin from "../../../core/corePlugin";
import { createTaskAwareTool } from "../../../core/taskAwareTool";
import { disposeActiveHookProcesses, drainActiveHookProcesses, runHookPoint } from "../../../core/agentHooks";
import { agentPermissionBridge } from "../../../bridges/agentPermissionBridge";
import { sessionHasConversation } from "../../../presets/agentPresetSelection";
import { createAppRpcUiContext } from "../../../pi/piRpcUiContext";
import { toModuleUrl } from "../../../workspace/profileArtifactResolution";
import { PiRuntimeCoordinator } from "../../../pi/piRuntimeCoordinator";
import { PiSessionRuntime } from "../../../pi/piSessionRuntime";
import type { AgentHostState } from "./stateShape";
import { defaultAgentWorkspaceDir, isPathWithin, piHome, piSessionDir } from "./hostPaths";
import { disposeInternal } from "./disposeInternal";
import { runInitPipeline } from "../../composition/initPipeline";
import { buildInitPipelineDeps } from "../../composition/initPipelineBuilder";
import { installMicrokernelHost } from "../../composition/microkernelHost";
import { installHostModules, type InstallHostModuleDepsWithDomains } from "../../composition/installHostModules";
import { buildInstallHostModuleDeps } from "../../composition/installHostModulesDeps";
import { provideRpcUiContext } from "../../composition/provideRpcUiContext";
import { init, rebindSession, dispose, emitRendererEvent } from "../../composition/lifecyclePublic";
import { canonicalEventNamespace, emitPluginEvent, eventNamespace, pluginLifecycleQueue } from "../../plugins/pluginEventBus";
import { enqueueLifecycle } from "./lifecycle";
import { readModelsConfig } from "../../providers";
import { publicQueueItems } from "../../sessions/sessionQueueItems";
import { mcpStatus, reloadMcp } from "../../plugins/mcpRuntime";
import { prompt as promptImpl, abort as abortImpl, promptContent as promptContentImpl, onEvent as onEventImpl } from "../agentPrompt";
import { setModel as setModelImpl, getModel as getModelImpl, setThinkingLevel as setThinkingLevelImpl } from "../agentModel";
import { getSession as getSessionImpl } from "../agentPrompt";
import { persistPiSessionHeader as persistPiSessionHeaderImpl } from "../../sessions/sessionStore";
import { listSessions as listSessionsImpl } from "../../sessions/sessionMetadata";
import { listSubagentChildren as listSubagentChildrenImpl, promptSubagent as promptSubagentImpl, interruptSubagent as interruptSubagentImpl } from "../../subagents/common/runtime";
import { ensureContinuableSubagent as ensureContinuableSubagentImpl } from "../../providers/deepseek/agentRuntime";
import { capturePiProfileSnapshot, restorePiProfileSnapshot } from "../../plugins/profile/snapshot";
import { captureDeepSeekCapabilityServices, restoreDeepSeekCapabilityServices } from "../../permissions/workbenchScope";
import { syncDeepSeekCordisRuntime, deepSeekCoreRuntimeEntries } from "../../providers/deepseek/cordisRuntime";
import { syncMarketplacePiExtensionStatuses } from "../../plugins/profile/marketplaceStatus";
import { readOverridePatches } from "../../plugins/profile/overridePatches";
import { runtimeProfileBundle } from "../../plugins/profile/bundles";
import { reconcileProfileArtifacts } from "../../plugins/profileArtifactReconciler";
import { configurePiExtensions, reportPiExtensionErrors } from "../../plugins/piExtensionConfigure";
import { captureReloadableContextServices, restoreCapturedContextServices } from "./contextServicesSnapshot";
import { rollbackPiProfile, scheduleProfileReload } from "../../plugins/profileReloadTransaction";
import { artifactPackageJsonByName } from "../../plugins/profile/paths";
import { discoverProfileRemoteContributionsImpl } from "../../plugins/profile/remoteContributions";
import { discoverRendererPluginManifest as discoverRendererPluginManifestImpl } from "../../plugins/profile/rendererManifest";
import { disposeProfileTypertRegistrations } from "../../plugins/profile/contributionsPure";
import { profilePackages as profilePackagesImpl } from "../../plugins/profile/unifiedPackages";
import { refreshMarketplacePiResourcePaths, setProfilePiResourcePaths, profileArtifactModuleUrl } from "../../plugins/profile/resourcePaths";
import { startProfileWatchers as startProfileWatchersImpl, stopProfileWatchers } from "../../plugins/profile/watchers";
import { requestHookPermission } from "../../permissions/hookPermission";
import { setMarketplaceRuntimeHooks } from "../../tools/ide/marketplace";
import { createPiToolExtension, createSubagentResourceLoader, sessionPresetSelection } from "../presetHelpers";
import { questionAnswer } from "./dshBridgeHelpers";
import { listAllPiSessions, persistedSessionPath } from "../../plugins/piRuntimeFactories";

export interface AgentHostRuntimeInitDeps {
  state: AgentHostState;
  lifecycleAppendQueues: Map<string, Promise<void>>;
  listPlugins: () => PluginStatus[];
  modelFacingPresetTools: () => import("@earendil-works/pi-coding-agent").ToolDefinition[];
  profileResourceWatchPaths: () => string[];
}

export function createHostRuntimeInitializer(deps: AgentHostRuntimeInitDeps) {
  const { state, lifecycleAppendQueues, listPlugins, modelFacingPresetTools, profileResourceWatchPaths } = deps;

  const piSessionRuntime = new PiSessionRuntime();
  state.resolveSession = (sessionId?: string) => piSessionRuntime.getSession(sessionId);
  state.setSessionBusy = (sessionId: string, busy: boolean) => piSessionRuntime.setBusy(sessionId, busy);
  state.hasBusySession = () => piSessionRuntime.hasBusySession();

  const piRuntimeCoordinator = new PiRuntimeCoordinator({
    getSession: () => piSessionRuntime.session,
    getResourceLoader: () => state.piResourceLoader,
    generationGate: createGenerationGate(),
    onReload: (generation, reason) => {
      const previousGeneration = state.piGeneration;
      state.piGeneration = generation;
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
        generation: state.piGeneration,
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
      if (state.session && !piSessionRuntime.hasBusySession()) await disposeInternal();
      const cwd = opts?.cwd ?? defaultAgentWorkspaceDir();
      await runInitPipeline(buildInitPipelineDeps({
        state,
        cwd,
        piHome,
        isPathWithin,
        piSessionDir,
        emitPluginEvent,
        emitRendererEvent,
        piSessionRuntime,
        installMicrokernelHost: (hostDeps) => installMicrokernelHost(state, hostDeps),
        getMicrokernelHostDeps: buildMicrokernelHostDeps,
        appCorePlugin,
        baseUrl: import.meta.url,
        reportPiExtensionErrors,
        listPlugins,
      }, { sessionPath: opts?.sessionPath }));
    } finally {
      releaseInFlight();
      initializeInFlight = null;
    }
  };

  const installMicrokernelDepsClosures = {
    state,
    piHome,
    isPathWithin,
    piSessionDir,
    toModuleUrl,
    emitPluginEvent,
    emitRendererEvent,
    listAllPiSessions,
    persistedSessionPath,
    enqueueLifecycle,
    lifecycleAppendQueues,
    initialize,
    rebindSession,
    dispose: dispose(enqueueLifecycle),
    piRuntimeCoordinator,
    piSessionRuntime,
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
    setProfilePiResourcePaths,
    refreshMarketplacePiResourcePaths,
    sessionPresetSelection,
    provideRpcUiContext,
    questionAnswer,
    createAppRpcUiContext,
    requestHookPermission,
    createPiToolExtension,
    sessionHasConversation,
    capturePiProfileSnapshot,
    restorePiProfileSnapshot,
    captureDeepSeekCapabilityServices,
    restoreDeepSeekCapabilityServices,
    materializeAppProfile,
    createAppProfile,
    composePluginPatches,
    syncDeepSeekCordisRuntime,
    deepSeekCoreRuntimeEntries,
    reloadMcp: () => reloadMcp(state),
    syncMarketplacePiExtensionStatusesImpl: syncMarketplacePiExtensionStatuses,
    startProfileWatchers: () => startProfileWatchersImpl(state, () => scheduleProfileReload(), () => profileResourceWatchPaths()),
    readOverridePatches,
    runtimeProfileBundle,
    reconcileProfileArtifacts,
    configurePiExtensionsImpl: configurePiExtensions,
    reportPiExtensionErrors,
    captureReloadableContextServices,
    restoreCapturedContextServices,
    rollbackPiProfile,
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
    persistPiSessionHeaderImpl,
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
      refreshResources: () => refreshMarketplacePiResourcePaths(),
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

  return { initialize, piSessionRuntime, piRuntimeCoordinator };
}

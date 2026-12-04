/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createGenerationGate, composePluginPatches, materializeNinIDEProfile, type PluginStatus } from "@ninide/plugin-host";
import { createNinIDEProfile } from "@ninide/bundle-base";
import { workspaceRegistry } from "../permissions/workbenchScope";
import * as ninIDECorePlugin from "../../core/ninideCorePlugin";
import { createTaskAwareTool } from "../../core/taskAwareTool";
import { disposeActiveHookProcesses, drainActiveHookProcesses, runHookPoint } from "../../core/agentHooks";
import { agentPermissionBridge } from "../../bridges/agentPermissionBridge";
import { sessionHasConversation } from "../../presets/agentPresetSelection";
import { createNinIDERpcUiContext } from "../../pi/piRpcUiContext";
import { toModuleUrl } from "../../workspace/profileArtifactResolution";
import { PiRuntimeCoordinator } from "../../pi/piRuntimeCoordinator";
import { PiSessionRuntime } from "../../pi/piSessionRuntime";
import type { AgentHostState } from "./stateShape";
import { defaultAgentWorkspaceDir, isPathWithin, piHome, piSessionDir } from "./hostPaths";
import { disposeInternal } from "./disposeInternal";
import { runInitPipeline } from "../bootstrap/initPipeline";
import { buildInitPipelineDeps } from "../bootstrap/initPipelineBuilder";
import { installMicrokernelHost } from "../bootstrap/microkernelHost";
import { installHostModules, type InstallHostModuleDepsWithDomains } from "../bootstrap/installHostModules";
import { buildInstallHostModuleDeps } from "../bootstrap/installHostModulesDeps";
import { provideRpcUiContext } from "../bootstrap/provideRpcUiContext";
import { init, rebindSession, dispose, emitRendererEvent } from "../bootstrap/lifecyclePublic";
import { canonicalEventNamespace, emitPluginEvent, eventNamespace, pluginLifecycleQueue } from "../plugins/pluginEventBus";
import { enqueueLifecycle } from "./lifecycle";
import { readModelsConfig } from "../modelsConfig";
import { publicQueueItems } from "../session/sessionQueueItems";
import { reloadMcp } from "../plugins/mcpRuntime";
import { prompt as promptImpl, abort as abortImpl, promptContent as promptContentImpl, onEvent as onEventImpl } from "../agent/agentPrompt";
import { setModel as setModelImpl, getModel as getModelImpl, setThinkingLevel as setThinkingLevelImpl } from "../agent/agentModel";
import { getSession as getSessionImpl } from "../agent/agentPrompt";
import { persistPiSessionHeader as persistPiSessionHeaderImpl } from "../session/sessionStore";
import { listSessions as listSessionsImpl } from "../session/sessionMetadata";
import { listSubagentChildren as listSubagentChildrenImpl, promptSubagent as promptSubagentImpl, interruptSubagent as interruptSubagentImpl } from "../../subagents/common/runtime";
import { ensureContinuableSubagent as ensureContinuableSubagentImpl } from "../deepseek/agentRuntime";
import { capturePiProfileSnapshot, restorePiProfileSnapshot } from "../profile/snapshot";
import { captureDeepSeekCapabilityServices, restoreDeepSeekCapabilityServices } from "../permissions/workbenchScope";
import { syncDeepSeekCordisRuntime, deepSeekCoreRuntimeEntries } from "../deepseek/cordisRuntime";
import { syncMarketplacePiExtensionStatuses } from "../profile/marketplaceStatus";
import { readOverridePatches } from "../profile/overridePatches";
import { runtimeProfileBundle } from "../profile/bundles";
import { reconcileProfileArtifacts } from "../plugins/profileArtifactReconciler";
import { configurePiExtensions, reportPiExtensionErrors } from "../plugins/piExtensionConfigure";
import { captureReloadableContextServices, restoreCapturedContextServices } from "./contextServicesSnapshot";
import { rollbackPiProfile, scheduleProfileReload } from "../plugins/profileReloadTransaction";
import { artifactPackageJsonByName } from "../profile/paths";
import { discoverProfileRemoteContributionsImpl } from "../profile/remoteContributions";
import { discoverRendererPluginManifest as discoverRendererPluginManifestImpl } from "../profile/rendererManifest";
import { disposeProfileTypertRegistrations } from "../profile/contributionsPure";
import { profilePackages as profilePackagesImpl } from "../profile/unifiedPackages";
import { refreshMarketplacePiResourcePaths, setProfilePiResourcePaths, profileArtifactModuleUrl } from "../profile/resourcePaths";
import { startProfileWatchers as startProfileWatchersImpl, stopProfileWatchers } from "../profile/watchers";
import { requestHookPermission } from "../permissions/hookPermission";
import { createPiToolExtension, createSubagentResourceLoader, sessionPresetSelection } from "../agent/presetHelpers";
import { questionAnswer } from "./dshBridgeHelpers";
import { listAllPiSessions, persistedSessionPath } from "../plugins/piRuntimeFactories";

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
        ninIDECorePlugin,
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
    createNinIDERpcUiContext,
    requestHookPermission,
    createPiToolExtension,
    sessionHasConversation,
    capturePiProfileSnapshot,
    restorePiProfileSnapshot,
    captureDeepSeekCapabilityServices,
    restoreDeepSeekCapabilityServices,
    materializeNinIDEProfile,
    createNinIDEProfile,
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

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { SessionManager } from "@earendil-works/pi-coding-agent";
import { PresetSessionRuntime } from "../presets/presetSessionRuntime";
import { casdoorAuth } from "../../casdoor/casdoorAuth";
import { createWorkerCasdoorAuthAdapter, getWorkerMainBridge } from "../../agentSlot/workerBridge";
import { agentPermissionBridge } from "../bridges/agentPermissionBridge";
import * as ninsorAgentResources from "../ninsorAgent/ninsorAgentResources";
import { refreshNinsorHookConfigs } from "../plugins/profile/resourcePaths";
import type { NinsorAgentSessionRuntime } from "../ninsorAgent/ninsorAgentSessionRuntime";
import type { NinsorAgentRuntimeCoordinator } from "../ninsorAgent/ninsorAgentRuntimeCoordinator";
import type { AgentHostState } from "../../../../platform/agent/node/host/core/stateShape";
import type { InstallHostModuleDeps, InstallHostModuleDepsWithDomains } from "./installHostModules";

export interface InstallHostModuleDepsClosures {
   
  state: AgentHostState;
   
  ninsorAgentHome: () => string;
  isPathWithin: (root: string, candidate: string) => boolean;
  ninsorAgentSessionDir: (cwd: string) => string;
   
  toModuleUrl: (path: string) => string;
   
  emitPluginEvent: (type: string, payload: unknown) => void;
  emitRendererEvent: (channel: string, payload: unknown) => void;
   
  listAllNinsorSessions: () => Promise<unknown>;
  persistedSessionPath: (sessionId: string | undefined) => Promise<string | undefined>;
  enqueueLifecycle: <T>(operation: () => Promise<T>) => Promise<T>;
  lifecycleAppendQueues: Map<string, Promise<void>>;
  initialize: (opts?: { cwd?: string; sessionPath?: string; force?: boolean }) => Promise<void>;
  rebindSession: (sessionPath: string, cwd: string) => Promise<void>;
  dispose: () => Promise<void>;
  ninsorAgentRuntimeCoordinator: NinsorAgentRuntimeCoordinator;
  ninsorAgentSessionRuntime: NinsorAgentSessionRuntime;
   
  publicQueueItems: (activeSession: any) => readonly unknown[];
  workspaceRegistry: () => any;
  readModelsConfig: () => Promise<unknown>;
  canonicalEventNamespace: (type: string) => string | undefined;
  eventNamespace: (type: string) => string;
   
  createSubagentResourceLoader: (cwd: string) => Promise<unknown>;
  createTaskAwareTool: (...args: any[]) => any;
  modelFacingPresetTools: () => any[];
  runHookPoint: (...args: any[]) => any;
   
  profileArtifactModuleUrl: (path: string) => string;
  profilePackages: () => Promise<readonly unknown[]>;
  pluginLifecycleQueue: any;
  setProfileNinsorResourcePaths: (paths: any) => void;
  refreshMarketplaceNinsorResourcePaths: () => Promise<void>;
  sessionPresetSelection: (sessionPath?: string | null) => Promise<string | null | undefined>;
   
  provideRpcUiContext: (...args: any[]) => any;
  questionAnswer: (value: any, questionKey?: string) => string | undefined;
  createAppRpcUiContext: (...args: any[]) => any;
  requestHookPermission: (...args: any[]) => any;
  createNinsorToolExtension: (...args: any[]) => any;
  sessionHasConversation: (...args: any[]) => any;
   
  permissionBridge: typeof agentPermissionBridge;
   
  captureNinsorProfileSnapshot: (...args: any[]) => any;
  restoreNinsorProfileSnapshot: (...args: any[]) => any;
   
  captureDeepSeekCapabilityServices: (...args: any[]) => any;
  restoreDeepSeekCapabilityServices: (...args: any[]) => any;
  materializeAppProfile: (...args: any[]) => any;
  createAppProfile: (...args: any[]) => any;
  composePluginPatches: (...args: any[]) => any;
  syncDeepSeekCordisRuntime: (...args: any[]) => any;
  deepSeekCoreRuntimeEntries: (...args: any[]) => any;
  reloadMcp: () => Promise<void>;
  syncMarketplaceNinsorExtensionStatusesImpl: (...args: any[]) => any;
  startProfileWatchers: () => Promise<void>;
  readOverridePatches: (...args: any[]) => any;
  runtimeProfileBundle: any;
  reconcileProfileArtifacts: (...args: any[]) => any;
  configureNinsorExtensionsImpl: (...args: any[]) => any;
  reportNinsorExtensionErrors: (...args: any[]) => any;
  captureReloadableContextServices: () => Map<string, unknown>;
  restoreCapturedContextServices: (captured: Map<string, unknown>) => void;
  rollbackNinsorProfile: (...args: any[]) => any;
  scheduleProfileReload: (...args: any[]) => any;
  artifactPackageJsonByName: (...args: any[]) => any;
  discoverRendererPluginManifest: (...args: any[]) => any;

  discoverRemoteManifest: () => Promise<Map<string, unknown>>;
   
  promptImpl: (...args: any[]) => any;
  abortImpl: (...args: any[]) => any;
  listSessionsImpl: (cwd: string) => Promise<any>;
  listSubagentChildrenImpl: (parentSessionId: string) => Promise<any>;
  promptSubagentImpl: (...args: any[]) => any;
  interruptSubagentImpl: (...args: any[]) => any;
  ensureContinuableSubagentImpl: (...args: any[]) => any;
   
  setModel: (...args: any[]) => any;
  getSession: () => any;
  getModel: () => any;
  prompt: (...args: any[]) => any;
  abort: (...args: any[]) => any;
  setThinkingLevel: (...args: any[]) => any;
  promptContent: (...args: any[]) => any;
  onEvent: (handler: any) => any;
  persistNinsorSessionHeaderImpl: (...args: any[]) => any;
   
  stopProfileWatchers: () => void;
  disposeProfileTypertRegistrations: (...args: any[]) => any;
  disposeActiveHookProcesses: (...args: any[]) => any;
  drainActiveHookProcesses: (...args: any[]) => any;
}

export function buildInstallHostModuleDeps(
  closures: InstallHostModuleDepsClosures,
): InstallHostModuleDepsWithDomains {
  const flatDeps = {
    state: closures.state,
    ninsorAgentHome: closures.ninsorAgentHome,
    isPathWithin: closures.isPathWithin,
    ninsorAgentSessionDir: closures.ninsorAgentSessionDir,
    toModuleUrl: closures.toModuleUrl,
    emitPluginEvent: closures.emitPluginEvent,
    emitRendererEvent: closures.emitRendererEvent,
    listAllNinsorSessions: closures.listAllNinsorSessions,
    persistedSessionPath: closures.persistedSessionPath,
    enqueueLifecycle: closures.enqueueLifecycle,
    lifecycleAppendQueues: closures.lifecycleAppendQueues,
    initialize: closures.initialize,
    rebindSession: closures.rebindSession,
    dispose: closures.dispose,
    ninsorAgentRuntimeCoordinator: closures.ninsorAgentRuntimeCoordinator,
    publicQueueItems: closures.publicQueueItems as any,
    workspaceRegistry: closures.workspaceRegistry,
    readModelsConfig: closures.readModelsConfig,
    canonicalEventNamespace: closures.canonicalEventNamespace,
    eventNamespace: closures.eventNamespace,
    createSubagentResourceLoader: closures.createSubagentResourceLoader,
    createTaskAwareTool: closures.createTaskAwareTool,
    modelFacingPresetTools: closures.modelFacingPresetTools,
    runHookPoint: closures.runHookPoint,
    profileArtifactModuleUrl: closures.profileArtifactModuleUrl,
    profilePackages: closures.profilePackages,
    pluginLifecycleQueue: closures.pluginLifecycleQueue,
    setProfileNinsorResourcePaths: closures.setProfileNinsorResourcePaths,
    refreshMarketplaceNinsorResourcePaths: closures.refreshMarketplaceNinsorResourcePaths,
    refreshHookConfigs: () => refreshNinsorHookConfigs(),
    sessionPresetSelection: closures.sessionPresetSelection,
    replaceSession: ((opts: any) => closures.ninsorAgentSessionRuntime.replace(opts)) as any,
    sessionManagerOpen: ((sessionPath: string, options: any, cwd: string) =>
      SessionManager.open(sessionPath, options, cwd)) as any,
    provideRpcUiContext: closures.provideRpcUiContext,
    questionAnswer: closures.questionAnswer,
    createAppRpcUiContext: closures.createAppRpcUiContext,
    requestHookPermission: closures.requestHookPermission,
    createNinsorToolExtension: closures.createNinsorToolExtension,
    listAgentPresets: ((cwd: string) => ninsorAgentResources.listAgentPresets(cwd)) as any,
    readAgentPresetDefaults: (() => ninsorAgentResources.readAgentPresetDefaults()) as any,
    writeAgentPresetDefault: ((id?: string) => ninsorAgentResources.writeAgentPresetDefault(id)) as any,
    readAgentPreset: ((id: string, cwd: string) => ninsorAgentResources.readAgentPreset(id, cwd)) as any,
    createPresetSessionRuntime: ((opts: any) => new PresetSessionRuntime(opts)) as any,
    sessionHasConversation: closures.sessionHasConversation as any,
    ninsorAgentRuntimeCoordinatorReload: ((reason: string) => closures.ninsorAgentRuntimeCoordinator.reload(reason)),
    ninsorAgentSessionRuntimeDispose: () => closures.ninsorAgentSessionRuntime.dispose(),
    stopProfileWatchers: closures.stopProfileWatchers,
    disposeProfileTypertRegistrations: closures.disposeProfileTypertRegistrations as any,
    disposeActiveHookProcesses: closures.disposeActiveHookProcesses,
    drainActiveHookProcesses: closures.drainActiveHookProcesses,
    casdoorStatus: () => {
      const bridge = getWorkerMainBridge();
      return (bridge ? createWorkerCasdoorAuthAdapter(bridge) : casdoorAuth).status();
    },
    permissionReadRules: () => closures.permissionBridge.readRules(),
    permissionWriteRules: (rules: any) => closures.permissionBridge.writeRules(rules),
    captureNinsorProfileSnapshot: closures.captureNinsorProfileSnapshot as any,
    restoreNinsorProfileSnapshot: closures.restoreNinsorProfileSnapshot as any,
    captureDeepSeekCapabilityServices: closures.captureDeepSeekCapabilityServices,
    restoreDeepSeekCapabilityServices: closures.restoreDeepSeekCapabilityServices,
    materializeAppProfile: closures.materializeAppProfile,
    createAppProfile: closures.createAppProfile as any,
    composePluginPatches: closures.composePluginPatches,
    syncDeepSeekCordisRuntime: closures.syncDeepSeekCordisRuntime,
    deepSeekCoreRuntimeEntries: closures.deepSeekCoreRuntimeEntries,
     
    syncMarketplaceNinsorExtensionStatuses: closures.syncMarketplaceNinsorExtensionStatusesImpl as any,
    startProfileWatchers: closures.startProfileWatchers,
    readOverridePatches: closures.readOverridePatches,
    runtimeProfileBundle: closures.runtimeProfileBundle as any,
    reconcileProfileArtifacts: closures.reconcileProfileArtifacts,
    configureNinsorExtensions: closures.configureNinsorExtensionsImpl as any,
    reportNinsorExtensionErrors: closures.reportNinsorExtensionErrors,
    captureReloadableContextServices: closures.captureReloadableContextServices,
    restoreCapturedContextServices: closures.restoreCapturedContextServices,
    rollbackNinsorProfile: closures.rollbackNinsorProfile as any,
    scheduleProfileReload: () => { void closures.scheduleProfileReload(); },
    artifactPackageJsonByName: closures.artifactPackageJsonByName,
    discoverRendererPluginManifest: async (...args: any[]) => Array.from(await closures.discoverRendererPluginManifest(...args)),
    discoverRemoteManifest: closures.discoverRemoteManifest,
     
    discoverRemote: () => closures.discoverRemoteManifest(),
    promptImpl: closures.promptImpl,
    abortImpl: closures.abortImpl,
    listSessionsImpl: closures.listSessionsImpl,
    listSubagentChildrenImpl: closures.listSubagentChildrenImpl,
    promptSubagentImpl: closures.promptSubagentImpl,
    interruptSubagentImpl: closures.interruptSubagentImpl,
    ensureContinuableSubagent: closures.ensureContinuableSubagentImpl,
    setModel: closures.setModel,
    getSession: closures.getSession,
    getModel: closures.getModel,
    prompt: closures.prompt,
    abort: closures.abort,
    setThinkingLevel: closures.setThinkingLevel,
    promptContent: closures.promptContent,
    onEvent: closures.onEvent,
    persistNinsorSessionHeader: closures.persistNinsorSessionHeaderImpl,
  };
  return {
    profile: flatDeps,
    session: flatDeps,
    plugin: flatDeps,
    runtime: flatDeps,
  } as unknown as InstallHostModuleDepsWithDomains;
}

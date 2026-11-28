 














import type { AgentHostState } from "../_state-shape";

 
 
 
import { installOverridePatches } from "../profile/override-patches";
import { installProfileSnapshot } from "../profile/snapshot";
import { installProfileBundles } from "../profile/bundles";
import { installProfileResourcePaths } from "../profile/resource-paths";
import { installUnifiedPackages } from "../profile/unified-packages";
import { installPresetHelpers } from "../preset-helpers";
import { installAgentPresetRuntime } from "../agent-preset-runtime";
import { installContextServicesSnapshot } from "../context-services-snapshot";
import { installDefaultPiPackageInstaller } from "../default-pi-package-installer";

 
 
 
import { installHarnessCursors } from "../harness-cursors";
import { installAgentModel } from "../agent-model";
import { installAgentPrompt } from "../agent-prompt";
import { installTeamRunner } from "../team-runner";
import { installDeepSeekAgentRuntime } from "../deepseek/agent-runtime";
import { installDeepSeekCordisRuntime } from "../deepseek/cordis-runtime";
import { installSessionMetadata } from "../session-metadata";
import { installSessionStore } from "../session-store";
import { installSubagentRuntime } from "../subagent-runtime";

 
 
 
import { installHookPermission } from "../hook-permission";
import { installPluginEventBus } from "../plugin-event-bus";
import { installPluginState } from "../plugin-state";
import { installPluginMutations } from "../plugin-mutations";
import { installPiExtensionConfigure } from "../pi-extension-configure";
import { installDisposeInternal } from "../dispose-internal";
import { installWorkbenchScope } from "../workbench-scope";
import { installWorkbenchScopeSync } from "../workbench-scope-sync";
import { installUiRequestResolver } from "../ui-request-resolver";
import { installTelemetrySink } from "../telemetry-sink";
import { installDshBridgeHelpers } from "../dsh-bridge-helpers";

 
 
 
import { installProfileReloadTransaction } from "../profile-reload-transaction";
import { installSessionRebind } from "../session-rebind";
import { installSessionProjection } from "../session-projection";
import { installSessionSwap } from "../session-swap";
import { installProfileArtifactReconciler } from "../profile-artifact-reconciler";
import { installPiRuntimeFactories } from "../pi-runtime-factories";
import { installPiRuntimeRefresh } from "../pi-runtime-refresh";
import { installDeepSeekAgentFactory } from "../deepseek-agent-factory";
import { installBeforeQuitHandler } from "../lifecycle/before-quit-handler";
import { installModelConfig } from "../models-config";
import { installInitOrchestration } from "../init-orchestration";

 






export interface InstallHostModuleDeps {
   
  state: AgentHostState;
  piHome: () => string;
  isPathWithin: (root: string, candidate: string) => boolean;
  piSessionDir: (cwd: string) => string;
  toModuleUrl: (path: string) => string;
  emitPluginEvent: (type: string, payload: unknown) => void;
  emitRendererEvent: (channel: string, payload: unknown) => void;
  hasRendererEventEmitter: () => boolean;
   
  listAllPiSessions: <T = unknown>() => any;
  persistedSessionPath: (sessionId: string | undefined) => Promise<string | undefined>;
  listPersistedSessionInfos: () => Promise<Array<{ id: string }>>;
  readPersistedSessionHeader: (sessionId: string) => Promise<{ title?: string; name?: string }>;
  persistPiSessionHeader: (session: any) => Promise<void>;
  pluginEvents: (query?: { sessionId?: string; sinceSequence?: number; limit?: number }) => any[];
   
  enqueueLifecycle: <T>(operation: () => Promise<T>) => Promise<T>;
  lifecycleAppendQueues: Map<string, Promise<void>>;
   
  initialize: (opts?: { cwd?: string; sessionPath?: string; force?: boolean }) => Promise<void>;
  rebindSession: (sessionPath: string, cwd: string) => Promise<void>;
  dispose: () => Promise<void>;
  replaceSession: (opts: any) => Promise<any>;
  sessionManagerOpen: (sessionPath: string, options: any, cwd: string) => any;
  piSessionRuntimeDispose: () => Promise<void>;
   
  getSession: () => any;
  getModel: () => any;
  prompt: (text: string, options?: any) => Promise<unknown>;
  abort: (options?: any) => Promise<unknown>;
  setModel: (modelId: string, options?: any) => Promise<unknown>;
  setThinkingLevel: (level: any, options?: any) => Promise<unknown>;
  promptContent: (content: readonly unknown[], mode?: "queue" | "steer") => Promise<unknown>;
  onEvent: (handler: any) => unknown;
  provideRpcUiContext: (deps: any) => any;
  createNinIDERpcUiContext: (deps: any) => any;
  questionAnswer: (value: any, questionKey?: string) => string | undefined;
   
  profilePackages: () => Promise<readonly unknown[]>;
  workspaceRegistry: unknown;
  publicQueueItems: (session: unknown) => readonly unknown[];
  readModelsConfig: () => unknown;
  canonicalEventNamespace: (...args: any[]) => any;
  eventNamespace: (...args: any[]) => any;
   
  createSubagentResourceLoader: (cwd: string) => Promise<any>;
  createTaskAwareTool: any;
  runHookPoint: any;
  profileArtifactModuleUrl: (id: string) => string;
  modelFacingPresetTools: unknown;
  ensureContinuableSubagent: (parentSessionId: string, childSessionId: string) => Promise<any>;
  listSubagentChildrenImpl: (parentSessionId: string) => Promise<any>;
  promptSubagentImpl: (parentSessionId: string, childSessionId: string, content: readonly any[]) => Promise<any>;
  interruptSubagentImpl: (parentSessionId: string, childSessionId: string) => Promise<any>;
   
  setProfilePiResourcePaths: (paths: any) => void;
  refreshMarketplacePiResourcePaths: () => Promise<void>;
  refreshHookConfigs: () => Promise<void>;
  syncMarketplacePiExtensionStatuses: () => Promise<void>;
  startProfileWatchers: () => Promise<void>;
  stopProfileWatchers: () => void;
  readOverridePatches: () => any;
  runtimeProfileBundle: () => any;
  reconcileProfileArtifacts: () => Promise<void>;
  rollbackPiProfile: () => any;
  scheduleProfileReload: () => void;
  artifactPackageJsonByName: any;
  capturePiProfileSnapshot: () => any;
  restorePiProfileSnapshot: (snapshot: any) => void;
  discoverRendererPluginManifest: () => Promise<readonly any[]>;
  materializeNinIDEProfile: (options: any) => Promise<{ profile: any; bundle: any }>;
  createNinIDEProfile: () => any;
   
  configurePiExtensions: (specs: readonly unknown[]) => void;
  reportPiExtensionErrors: () => void;
  builtinPiExtensionFactories: any;
  describeCompatibilityAdapterCommandsMarkdown: any;
  mergePiExtensionStatuses: any;
  piExtensionsResolvedResolvedPayload: any;
  resolvePiExtensions: any;
  applyPiExtensionOverrides: any;
  piRuntimeCoordinator: { reload: (reason: string) => Promise<void>; reloadUntilStable?: (check: () => number, reason: string) => Promise<void> };
  piRuntimeCoordinatorReload: (reason: string) => Promise<void>;
   
  permissionReadRules: () => any;
  permissionWriteRules: (rules: any) => void;
  requestHookPermission: any;
  casdoorStatus: () => any;
  disposeProfileTypertRegistrations: (values: Iterable<unknown>) => void;
  disposeActiveHookProcesses: () => void;
  drainActiveHookProcesses: () => Promise<void>;
   
  syncDeepSeekCordisRuntime: (entries: readonly any[]) => Promise<void>;
  deepSeekCoreRuntimeEntries: (patches: readonly any[]) => any[];
  composePluginPatches: (entries: readonly any[], patches: readonly any[][]) => any[];
  captureDeepSeekCapabilityServices: () => Map<string, unknown>;
  restoreDeepSeekCapabilityServices: (captured?: Map<string, unknown>) => Promise<void>;
   
  captureReloadableContextServices: () => Map<string, unknown>;
  restoreCapturedContextServices: (captured: Map<string, unknown>) => void;
   
  pluginLifecycleQueue: { enqueue: (...args: any[]) => any };
   
  createDeepSeekAgent: (options: any) => Promise<any>;
  resumeDeepSeekAgent: (options: any) => Promise<any>;
   
  promptImpl: any;
  abortImpl: any;
  listSessionsImpl: (cwd: string) => Promise<any>;
   
  sessionPresetSelection: (sessionPath?: string | null) => Promise<string | null | undefined>;
  listAgentPresets: (cwd: string) => Promise<any>;
  readAgentPresetDefaults: () => any;
  writeAgentPresetDefault: (id?: string) => Promise<any>;
  readAgentPreset: (id: string, cwd: string) => Promise<any>;
  createPresetSessionRuntime: (opts: any) => any;
  createPiToolExtension: () => any;
  createPiPlanModeFactory: () => any;
  sessionHasConversation: (sessionPath: string) => boolean;
}

 
 
 
 
 
type InstallerDeps<T extends (deps: any) => void> = Parameters<T>[0];

export type ProfileDomainDeps =
  & InstallerDeps<typeof installOverridePatches>
  & InstallerDeps<typeof installProfileSnapshot>
  & InstallerDeps<typeof installProfileBundles>
  & InstallerDeps<typeof installProfileResourcePaths>
  & InstallerDeps<typeof installUnifiedPackages>
  & InstallerDeps<typeof installPresetHelpers>
  & InstallerDeps<typeof installAgentPresetRuntime>
  & InstallerDeps<typeof installContextServicesSnapshot>
  & InstallerDeps<typeof installDefaultPiPackageInstaller>;

export type SessionDomainDeps =
  & InstallerDeps<typeof installHarnessCursors>
  & InstallerDeps<typeof installAgentModel>
  & InstallerDeps<typeof installAgentPrompt>
  & InstallerDeps<typeof installTeamRunner>
  & InstallerDeps<typeof installDeepSeekAgentRuntime>
  & InstallerDeps<typeof installDeepSeekCordisRuntime>
  & InstallerDeps<typeof installSessionMetadata>
  & InstallerDeps<typeof installSessionStore>
  & InstallerDeps<typeof installSubagentRuntime>;

export type PluginDomainDeps =
  & InstallerDeps<typeof installHookPermission>
  & InstallerDeps<typeof installPluginEventBus>
  & InstallerDeps<typeof installPluginState>
  & InstallerDeps<typeof installPluginMutations>
  & InstallerDeps<typeof installPiExtensionConfigure>
  & InstallerDeps<typeof installDisposeInternal>
  & InstallerDeps<typeof installWorkbenchScope>
  & InstallerDeps<typeof installWorkbenchScopeSync>
  & InstallerDeps<typeof installUiRequestResolver>
  & InstallerDeps<typeof installTelemetrySink>
  & InstallerDeps<typeof installDshBridgeHelpers>;

export type RuntimeDomainDeps =
  & InstallerDeps<typeof installProfileReloadTransaction>
  & InstallerDeps<typeof installSessionRebind>
  & InstallerDeps<typeof installSessionProjection>
  & InstallerDeps<typeof installSessionSwap>
  & InstallerDeps<typeof installProfileArtifactReconciler>
  & InstallerDeps<typeof installPiRuntimeFactories>
  & InstallerDeps<typeof installPiRuntimeRefresh>
  & InstallerDeps<typeof installDeepSeekAgentFactory>
  & InstallerDeps<typeof installBeforeQuitHandler>
  & InstallerDeps<typeof installModelConfig>
  & InstallerDeps<typeof installInitOrchestration>;

 





export interface InstallHostModuleDomainDeps {
  profile: ProfileDomainDeps;
  session: SessionDomainDeps;
  plugin: PluginDomainDeps;
  runtime: RuntimeDomainDeps;
}

 
export type InstallHostModuleDepsWithDomains = InstallHostModuleDomainDeps;
export type InstallHostModuleDomainInput = InstallHostModuleDomainDeps & { state: AgentHostState };

 







function installProfileDomain(state: AgentHostState, deps: ProfileDomainDeps): void {
  if (deps.state !== state) throw new Error("installHostModules received inconsistent state");
  installOverridePatches(deps);
  installProfileSnapshot(deps);
  installProfileBundles(deps);
  installProfileResourcePaths(deps);
  installUnifiedPackages(deps);
  installPresetHelpers(deps);
  installAgentPresetRuntime(deps);
  installContextServicesSnapshot(deps);
  installDefaultPiPackageInstaller(deps);
}

 








function installSessionDomain(state: AgentHostState, deps: SessionDomainDeps): void {
  if (deps.state !== state) throw new Error("installHostModules received inconsistent state");
  installHarnessCursors(deps);
  installAgentModel(deps);
  installAgentPrompt(deps);
  installTeamRunner(deps);
  installDeepSeekAgentRuntime(deps);
  installDeepSeekCordisRuntime(deps);
  installSessionMetadata(deps);
  installSessionStore(deps);
  installSubagentRuntime(deps);
}

 





function installPluginDomain(state: AgentHostState, deps: PluginDomainDeps): void {
  if (deps.state !== state) throw new Error("installHostModules received inconsistent state");
  installHookPermission(deps);
  installPluginEventBus(deps);
  installPluginState(deps);
  installPluginMutations(deps);
  installPiExtensionConfigure(deps);
  installDisposeInternal(deps);
  installWorkbenchScope(deps);
  installWorkbenchScopeSync(deps);
  installUiRequestResolver(deps);
  installTelemetrySink(deps);
  installDshBridgeHelpers(deps);
}

 










 
 
 
 
 
 
 
 
 
 
 
 
 
 
 
 
export const quitGateState: {
  backgroundDraining: boolean;
  quitGateInstalled: boolean;
} = {
  backgroundDraining: false,
  quitGateInstalled: false,
};

function installRuntimeDomain(state: AgentHostState, deps: RuntimeDomainDeps): void {
  if (deps.state !== state) throw new Error("installHostModules received inconsistent state");
  installProfileReloadTransaction(deps);
  installSessionRebind(deps);
  installSessionProjection(deps);
  installSessionSwap(deps);
  installProfileArtifactReconciler(deps);
  installPiRuntimeFactories(deps);
  installPiRuntimeRefresh(deps);
  installDeepSeekAgentFactory(deps);
   
   
   
   
  if (!quitGateState.quitGateInstalled) {
    installBeforeQuitHandler(deps);
  }
  installModelConfig(deps);
  installInitOrchestration(deps);
}

 








export function installHostModules(state: AgentHostState, deps: InstallHostModuleDomainInput): void {
  if (deps.profile.state !== state) throw new Error("installHostModules received inconsistent state");
  installProfileDomain(state, deps.profile);
  installSessionDomain(state, deps.session);
  installPluginDomain(state, deps.plugin);
  installRuntimeDomain(state, deps.runtime);
}

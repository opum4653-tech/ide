/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Context } from "@app/cordis";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import type { Api, Model } from "@earendil-works/pi-ai";
import type { AgentHostState } from "../mainAgent/core/stateShape";
import { initBrainHost, isPlaceholderTitleName } from "../brain";
import { getSessionRunCoordinator } from "../brain/controller/doorbellCoordinator";
import { invalidateSessionsCache } from "../mainAgent/core/cache";
import { bindBrainGoalSync } from "./wireDshServices";
import type { InstallHostModuleDeps, InstallHostModuleDepsWithDomains, InstallHostModuleDomainInput } from "./installHostModules";
import type { ElectronHarnessPluginLoader } from "../plugins/profile/loader";
import type { PluginStateStore } from "@app/plugin-host";
import type { PiToolRegistry } from "../mainAgent/core/stateShape";

export interface InitPipelineDeps {
   
  state: AgentHostState;
  cwd: () => string;
  piHome: () => string;
  isPathWithin: (root: string, candidate: string) => boolean;
  piSessionDir: (cwd: string) => string;
   
  emitPluginEvent: (type: string, payload: unknown) => void;
  emitRendererEvent: (channel: string, payload: unknown) => void;
   
  getMicrokernelHostDeps: () => InstallHostModuleDepsWithDomains;
  installMicrokernelHost: (deps: InstallHostModuleDomainInput) => void;
   
  bootstrapSessionEventLog: (state: AgentHostState, cwd: string) => Promise<void>;
  bootstrapModelRuntime: (state: AgentHostState) => Promise<void>;
  createToolRegistry: (onChange?: () => void) => unknown;
  createPiRuntime: () => unknown;
  createPiSessionFacade: () => unknown;
  refreshPiExtensions: () => void;
  createJobsRegistry: (deps: { state: AgentHostState; emitPluginEvent: (type: string, payload: unknown) => void }) => unknown;
  wireContextServices: (deps: unknown) => void;
  wireDshServices: (deps: unknown) => void;
  wireForwardedEvents: (deps: { state: AgentHostState; context: Context; emitRendererEvent: (channel: string, payload: unknown) => void; emitPluginEvent: (type: string, payload: unknown) => void }) => void;
  setupProfileOptions: (deps: { env: NodeJS.ProcessEnv }) => Promise<{ resolvedProfile: unknown; profileOptions: unknown }>;
  ensureDefaultPiPackages?: (deps: { profileDir: string }) => Promise<Array<{ status: string; spec?: string; error?: string }>>;
  initProfile: (deps: unknown) => Promise<{ profileBundle: unknown; profilePackageJson: string }>;
  initPluginLoader: (deps: unknown) => Promise<{ loader: { list(): unknown[] }; pluginState: unknown }>;
  initDeepSeek: (deps: unknown) => Promise<void>;

  initPiUserExtensions: (deps: unknown) => Promise<{
    loaded: number;
    failed: number;
    failedIds: string[];
  }>;

  initPiDshCoreExtensions: (deps: unknown) => Promise<{
    loaded: number;
    failed: number;
    failedIds: string[];
  }>;
  computeActiveAdapterIds: (deps: { state: AgentHostState }) => string[];
  injectSystemPromptSections: (deps: unknown) => Promise<void>;
  initSession: (deps: unknown) => Promise<void>;
   
  prompt: (text: string, options?: unknown) => Promise<unknown>;
  steer: (text: string, options?: unknown) => Promise<unknown>;
  followUp: (text: string, options?: unknown) => Promise<unknown>;
  abort: (options?: unknown) => Promise<unknown>;
  getModel: () => unknown;
  setModel: (modelId: string, options?: unknown) => Promise<unknown>;
  newSession: (cwd: string, modelId?: string, options?: unknown) => Promise<unknown>;
  loadSession: (sessionId: string, cwd: string, options?: unknown) => Promise<void>;
  listSessions: (cwd: string) => Promise<unknown>;
  listAllPiSessions: () => Promise<unknown>;
  listPersistedSessionHeadersImpl: () => Promise<unknown>;
  appendPersistedSessionEntriesImpl: (sessionId: string, entries: unknown[]) => Promise<unknown>;
  appendLifecycleSessionEntryImpl: (sessionId: string, entry: unknown) => Promise<unknown>;
  reserveDeepSeekPreparation: (deps: unknown) => Promise<unknown>;
  reserveDeepSeekAgent: (deps: unknown) => Promise<unknown>;
  createDeepSeekAgent: (options: unknown) => Promise<unknown>;
  resumeDeepSeekAgent: (options: unknown) => Promise<unknown>;
  createTeamRunner: (modelRuntime: ModelRuntime, cwd: string, getModel: () => unknown) => unknown;
  appCorePlugin: unknown;
  listSubagentChildren: (parentSessionId: string) => Promise<unknown>;
  listCommands: () => unknown[];
  listPluginInventory: () => Promise<unknown>;
  listPlugins: () => unknown[];
  listDshFileReferences: () => Promise<unknown>;
  listRunningTasks: () => unknown[];
  killTask: (taskId: string) => Promise<void>;
  remoteServiceContext: () => unknown;
  transitionDshGoal: (deps: unknown) => Promise<unknown>;
  appCapabilityPluginIndex: unknown;
  baseUrl: string;
  describeCompatibilityAdapterCommandsMarkdown: () => string;
  emitPiSessionEvent: (channel: string, payload: unknown) => void;
  captureFileSnapshot: (sessionId: string, toolCallId: string, toolName: string, args: unknown) => Promise<unknown>;
  sessionPresetSelection: (sessionPath?: string | null) => Promise<string | null | undefined>;
  mountConfiguredAgentPreset: (deps: unknown) => Promise<unknown>;
  startProfileWatchers: () => Promise<void>;
  refreshMarketplacePiResourcePaths: () => Promise<void>;
  configurePiExtensions: (deps: unknown) => Promise<unknown>;
  reportPiExtensionErrors: (deps: unknown) => Promise<unknown>;
  syncMarketplacePiExtensionStatuses: () => Promise<unknown>;
  nativePiResourcePaths: () => unknown;
  persistPiSessionHeaderImpl: (deps: unknown) => Promise<void>;
  piSessionRuntime: unknown;
  publicQueueItems: (activeSession: unknown) => readonly unknown[];
  eventNamespace: string;
  canonicalEventNamespace: string;
  createAppRpcUiContext: () => unknown;
  questionAnswer: (value: unknown, questionKey?: string) => string | undefined;
  piResources: unknown;
  refreshPiExtensionsFn: () => void;
  sessionPath?: string;
   
  setProfilePiResourcePaths?: (paths: unknown) => void;
  reconcileProfileArtifacts?: () => Promise<void>;
   
  emitPluginReadyEvent: (payload: { count: number }) => void;
}

export async function runInitPipeline(deps: InitPipelineDeps): Promise<Context> {
   
  console.log("[app-diag] init-pipeline stage=1 ENTER (SessionEventLog)");

  await deps.bootstrapSessionEventLog(deps.state, deps.cwd());
  console.log("[app-diag] init-pipeline stage=1 DONE");

  console.log("[app-diag] init-pipeline stage=2 ENTER (ModelRuntime)");
   
  await deps.bootstrapModelRuntime(deps.state);
  console.log("[app-diag] init-pipeline stage=2 DONE");
  const modelRuntime = deps.state.modelRuntime as ModelRuntime;

  console.log("[app-diag] init-pipeline stage=3 ENTER (installMicrokernelHost)");
  deps.installMicrokernelHost({
    profile: deps.getMicrokernelHostDeps().profile,
    session: deps.getMicrokernelHostDeps().session,
    plugin: deps.getMicrokernelHostDeps().plugin,
    runtime: deps.getMicrokernelHostDeps().runtime,
    state: deps.state,
  });
  console.log("[app-diag] init-pipeline stage=3 DONE");

  console.log("[app-diag] init-pipeline stage=4 ENTER (Context)");
  const context = new (await import("@app/cordis")).Context();
  deps.state.toolRegistry = deps.createToolRegistry(deps.refreshPiExtensionsFn) as PiToolRegistry;
  deps.state.toolRegistryRevision = 0;
  const piRuntime = deps.createPiRuntime();
  const piSession = deps.createPiSessionFacade();
  context.provide("eventLog", {
    list: (query?: { sessionId?: string; sinceSequence?: number; limit?: number }) =>
      deps.state.sessionEventLog?.snapshot(query) ?? [],
    lastSequence: () => deps.state.sessionEventLog?.lastSequence() ?? deps.state.eventSequence,
  });
  const jobs = deps.createJobsRegistry({ state: deps.state, emitPluginEvent: deps.emitPluginEvent });
  deps.wireContextServices({
    cwd: deps.cwd(), state: deps.state, context, modelRuntime, piRuntime, piSession, jobs,
    prompt: deps.prompt, steer: deps.steer, followUp: deps.followUp, abort: deps.abort,
    getModel: deps.getModel, setModel: deps.setModel,
    newSession: deps.newSession, loadSession: deps.loadSession,
    listSessions: deps.listSessions, listAllPiSessions: deps.listAllPiSessions,
    listPersistedSessionHeadersImpl: deps.listPersistedSessionHeadersImpl,
    appendPersistedSessionEntriesImpl: deps.appendPersistedSessionEntriesImpl,
    appendLifecycleSessionEntryImpl: deps.appendLifecycleSessionEntryImpl,
    reserveDeepSeekPreparation: deps.reserveDeepSeekPreparation,
    reserveDeepSeekAgent: deps.reserveDeepSeekAgent,
    createDeepSeekAgent: deps.createDeepSeekAgent, resumeDeepSeekAgent: deps.resumeDeepSeekAgent,
    createTeamRunner: deps.createTeamRunner,
    appCorePlugin: deps.appCorePlugin,
    listSubagentChildren: deps.listSubagentChildren,
  });
  deps.wireDshServices({
    context, state: deps.state,
    transitionDshGoal: deps.transitionDshGoal as unknown as ((
      goal: unknown,
      ref: { id?: string; revision?: number } | undefined,
      phase: "active" | "paused" | "blocked" | "complete",
    ) => unknown),
  });
  deps.state.context = context;
  deps.wireForwardedEvents({ state: deps.state, context, emitRendererEvent: deps.emitRendererEvent, emitPluginEvent: deps.emitPluginEvent });
  const brainController = await initBrainHost({
    getModelRuntime: () => deps.state.modelRuntime,
    getFallbackModel: () => deps.state.model as Model<Api> | undefined,
    dispatchFollowUp: async (sessionId, text) => {
      const coordinator = getSessionRunCoordinator();
      if (coordinator.isRunning(sessionId)) {
        await deps.followUp(text, { sessionId });
        return;
      }
      await coordinator.wake(sessionId, async (runSignal) => {
        await deps.followUp(text, { sessionId, signal: runSignal });
      });
    },
    emitRendererEvent: deps.emitRendererEvent,
    shouldAutoTitleSession: (sessionId) => {
      const target =
        deps.state.resolveSession?.(sessionId) ??
        (deps.state.session?.sessionId === sessionId ? deps.state.session : undefined);
      if (!target) return false;
      return isPlaceholderTitleName(target.sessionManager?.getSessionName?.());
    },
    onSessionTitle: ({ sessionId, title }) => {
      const target =
        deps.state.resolveSession?.(sessionId) ??
        (deps.state.session?.sessionId === sessionId ? deps.state.session : undefined);
      if (!target) return;
      if (!isPlaceholderTitleName(target.sessionManager?.getSessionName?.())) return;
      target.setSessionName(title);
      invalidateSessionsCache();
    },
  });
  context.provide("brain", brainController);
  bindBrainGoalSync(brainController);
  await context.start();
  console.log("[app-diag] init-pipeline stage=4 DONE");

  console.log("[app-diag] init-pipeline stage=5 ENTER (ProfileOptions)");
  let profilePackageJson: string | undefined;
  const { resolvedProfile, profileOptions } = await deps.setupProfileOptions({ env: process.env });
  if (process.env.APP_INSTALL_DEFAULT_PI === "1" && (profileOptions as { profileDir?: string })?.profileDir) {
    void deps.ensureDefaultPiPackages?.({ profileDir: (profileOptions as { profileDir: string }).profileDir })
      .then((results) => {
        const failed = results.filter((r) => r.status === "failed");
        const installed = results.filter((r) => r.status === "installed");
        if (installed.length || failed.length) {
          console.log(
            `[app] default Pi bundle: installed=${installed.length} skipped=${results.filter((r) => r.status === "skipped").length} failed=${failed.length}`,
            failed.map((r) => `${r.spec}: ${r.error}`),
          );
        }
      })
      .catch((error) => {
        console.warn("[app] default Pi bundle install failed:", error);
      });
  }

  console.log("[app-diag] init-pipeline stage=5 DONE");
  console.log("[app-diag] init-pipeline stage=6 ENTER (initProfile)");
  const { profileBundle, profilePackageJson: materializedProfilePackageJson } = await deps.initProfile({
    state: deps.state, resolvedProfile, profileOptions,
    piHome: deps.piHome, emitPluginEvent: deps.emitPluginEvent,
    setProfilePiResourcePaths: deps.setProfilePiResourcePaths,
    startProfileWatchers: deps.startProfileWatchers,
  });
  profilePackageJson = materializedProfilePackageJson;
  const { loader, pluginState } = await deps.initPluginLoader({
    state: deps.state, cwd: deps.cwd(), context, baseUrl: deps.baseUrl,
    emitPluginEvent: deps.emitPluginEvent,
    appCorePlugin: deps.appCorePlugin,
    appCapabilityPluginIndex: deps.appCapabilityPluginIndex,
  });
  deps.state.loader = loader as ElectronHarnessPluginLoader;
  deps.state.pluginState = pluginState as PluginStateStore;
  console.log("[app-diag] init-pipeline stage=6.5 ENTER (initDeepSeek)");
  await deps.initDeepSeek({
    state: deps.state, context, loader, profileBundle, baseUrl: deps.baseUrl,
    emitPluginEvent: deps.emitPluginEvent,
  });

  console.log("[app-diag] init-pipeline stage=6.5 DONE");

  console.log("[app-diag] init-pipeline stage=6.6 ENTER (initPiUserExtensions)");
  deps.state.userExtensionResult = await deps.initPiUserExtensions({
    state: deps.state, cwd: deps.cwd(),
    emitPluginEvent: deps.emitPluginEvent,
  });
  console.log("[app-diag] init-pipeline stage=6.6 DONE");

  console.log("[app-diag] init-pipeline stage=6.7 ENTER (initPiDshCoreExtensions)");
  deps.state.dshCoreExtensionResult = await deps.initPiDshCoreExtensions({
    state: deps.state, cwd: deps.cwd(),
    emitPluginEvent: deps.emitPluginEvent,
    dshCorePaths: [...deps.state.dshCoreExtensionPathsOverride],
  });
  console.log("[app-diag] init-pipeline stage=6.7 DONE");

  console.log("[app-diag] init-pipeline stage=7 ENTER (computeActiveAdapterIds + initSession)");
  const activeAdapterIds = deps.computeActiveAdapterIds({ state: deps.state });
  await deps.injectSystemPromptSections({
    cwd: deps.cwd(), context: deps.state.context!, piResources: deps.piResources,
    describeCompatibilityAdapterCommandsMarkdown: deps.describeCompatibilityAdapterCommandsMarkdown,
    activeAdapterIds,
  });
  await deps.initSession({
    state: deps.state, context, loader, cwd: deps.cwd(), modelRuntime, sessionPath: deps.sessionPath,
    emitPluginEvent: deps.emitPluginEvent, emitRendererEvent: deps.emitRendererEvent,
    emitPiSessionEvent: deps.emitPiSessionEvent, captureFileSnapshot: deps.captureFileSnapshot,
    sessionPresetSelection: deps.sessionPresetSelection,
    mountConfiguredAgentPreset: deps.mountConfiguredAgentPreset,
    startProfileWatchers: deps.startProfileWatchers,
    refreshMarketplacePiResourcePaths: deps.refreshMarketplacePiResourcePaths,
    configurePiExtensions: deps.configurePiExtensions,
    reportPiExtensionErrors: deps.reportPiExtensionErrors,
    syncMarketplacePiExtensionStatuses: deps.syncMarketplacePiExtensionStatuses,
    nativePiResourcePaths: deps.nativePiResourcePaths,
    persistPiSessionHeaderImpl: deps.persistPiSessionHeaderImpl,
    piSessionRuntime: deps.piSessionRuntime,
    publicQueueItems: deps.publicQueueItems,
    eventNamespace: deps.eventNamespace,
    canonicalEventNamespace: deps.canonicalEventNamespace,
    createAppRpcUiContext: deps.createAppRpcUiContext,
    questionAnswer: deps.questionAnswer,
    piHome: deps.piHome, piSessionDir: deps.piSessionDir,
    createTeamRunner: deps.createTeamRunner,
  });

  console.log("[app-diag] init-pipeline stage=7 DONE");
  console.log("[app-diag] init-pipeline stage=8 ENTER (emitPluginReadyEvent)");
  deps.emitPluginReadyEvent({ count: loader.list().length });
  console.log("[app-diag] init-pipeline stage=8 DONE");

  return context;
}

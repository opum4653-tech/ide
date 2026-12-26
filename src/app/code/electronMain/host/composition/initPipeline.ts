/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Context } from "@app/cordis";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import type { Api, Model } from "@earendil-works/pi-ai";
import type { AgentHostState } from "../../../../platform/agent/node/host/core/stateShape";
import { initBrainHost, isPlaceholderTitleName } from "../../../../platform/agent/node/brain";
import { getSessionRunCoordinator } from "../../../../platform/agent/node/brain/controller/doorbellCoordinator";
import { invalidateSessionsCache } from "../../../../platform/agent/node/host/core/cache";
import { clearPendingBrainContinuation } from "./pendingContinuation";
import type { InstallHostModuleDeps, InstallHostModuleDepsWithDomains, InstallHostModuleDomainInput } from "./installHostModules";
import type { ElectronHarnessPluginLoader } from "../plugins/profile/loader";
import type { PluginStateStore } from "@app/pluginHost";
import type { NinsorAgentToolRegistry } from "../../../../platform/agent/node/host/core/stateShape";

export interface InitPipelineDeps {
   
  state: AgentHostState;
  cwd: () => string;
  ninsorAgentHome: () => string;
  isPathWithin: (root: string, candidate: string) => boolean;
  ninsorAgentSessionDir: (cwd: string) => string;
   
  emitPluginEvent: (type: string, payload: unknown) => void;
  emitRendererEvent: (channel: string, payload: unknown) => void;
   
  getMicrokernelHostDeps: () => InstallHostModuleDepsWithDomains;
  installMicrokernelHost: (deps: InstallHostModuleDomainInput) => void;
   
  bootstrapSessionEventLog: (state: AgentHostState, cwd: string) => Promise<void>;
  bootstrapModelRuntime: (state: AgentHostState) => Promise<void>;
  createToolRegistry: (onChange?: () => void) => unknown;
  createNinsorRuntime: () => unknown;
  createNinsorSessionFacade: () => unknown;
  refreshNinsorExtensions: () => void;
  createJobsRegistry: (deps: { state: AgentHostState; emitPluginEvent: (type: string, payload: unknown) => void }) => unknown;
  wireContextServices: (deps: unknown) => void;
  wireForwardedEvents: (deps: { state: AgentHostState; context: Context; emitRendererEvent: (channel: string, payload: unknown) => void; emitPluginEvent: (type: string, payload: unknown) => void }) => void;
  setupProfileOptions: (deps: { env: NodeJS.ProcessEnv }) => Promise<{ resolvedProfile: unknown; profileOptions: unknown }>;
  ensureDefaultNinsorPackages?: (deps: { profileDir: string }) => Promise<Array<{ status: string; spec?: string; error?: string }>>;
  initProfile: (deps: unknown) => Promise<{ profileBundle: unknown; profilePackageJson: string }>;
  initPluginLoader: (deps: unknown) => Promise<{ loader: { list(): unknown[] }; pluginState: unknown }>;
  initDeepSeek: (deps: unknown) => Promise<void>;

  initNinsorUserExtensions: (deps: unknown) => Promise<{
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
  listAllNinsorSessions: () => Promise<unknown>;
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
  emitNinsorSessionEvent: (channel: string, payload: unknown) => void;
  captureFileSnapshot: (sessionId: string, toolCallId: string, toolName: string, args: unknown) => Promise<unknown>;
  sessionPresetSelection: (sessionPath?: string | null) => Promise<string | null | undefined>;
  mountConfiguredAgentPreset: (deps: unknown) => Promise<unknown>;
  startProfileWatchers: () => Promise<void>;
  refreshMarketplaceNinsorResourcePaths: () => Promise<void>;
  configureNinsorExtensions: (deps: unknown) => Promise<unknown>;
  reportNinsorExtensionErrors: (deps: unknown) => Promise<unknown>;
  syncMarketplaceNinsorExtensionStatuses: () => Promise<unknown>;
  nativeNinsorResourcePaths: () => unknown;
  persistNinsorSessionHeaderImpl: (deps: unknown) => Promise<void>;
  ninsorAgentSessionRuntime: unknown;
  publicQueueItems: (activeSession: unknown) => readonly unknown[];
  eventNamespace: string;
  canonicalEventNamespace: string;
  createAppRpcUiContext: () => unknown;
  questionAnswer: (value: unknown, questionKey?: string) => string | undefined;
  ninsorAgentResources: unknown;
  refreshNinsorExtensionsFn: () => void;
  sessionPath?: string;
   
  setProfileNinsorResourcePaths?: (paths: unknown) => void;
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
  deps.state.toolRegistry = deps.createToolRegistry(deps.refreshNinsorExtensionsFn) as NinsorAgentToolRegistry;
  deps.state.toolRegistryRevision = 0;
  const ninsorAgentRuntime = deps.createNinsorRuntime();
  const ninsorAgentSession = deps.createNinsorSessionFacade();
  context.provide("eventLog", {
    list: (query?: { sessionId?: string; sinceSequence?: number; limit?: number }) =>
      deps.state.sessionEventLog?.snapshot(query) ?? [],
    lastSequence: () => deps.state.sessionEventLog?.lastSequence() ?? deps.state.eventSequence,
  });
  const jobs = deps.createJobsRegistry({ state: deps.state, emitPluginEvent: deps.emitPluginEvent });
  deps.wireContextServices({
    cwd: deps.cwd(), state: deps.state, context, modelRuntime, ninsorAgentRuntime, ninsorAgentSession, jobs,
    prompt: deps.prompt, steer: deps.steer, followUp: deps.followUp, abort: deps.abort,
    getModel: deps.getModel, setModel: deps.setModel,
    newSession: deps.newSession, loadSession: deps.loadSession,
    listSessions: deps.listSessions, listAllNinsorSessions: deps.listAllNinsorSessions,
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
  deps.state.context = context;
  deps.wireForwardedEvents({ state: deps.state, context, emitRendererEvent: deps.emitRendererEvent, emitPluginEvent: deps.emitPluginEvent });
  const brainController = await initBrainHost({
    getModelRuntime: () => deps.state.modelRuntime,
    getFallbackModel: () => deps.state.model as Model<Api> | undefined,
    dispatchFollowUp: async (sessionId, text) => {
      const coordinator = getSessionRunCoordinator();
      if (coordinator.isRunning(sessionId)) {
        // Prompt already executes inside SessionRunCoordinator; enqueue continuation
        // without blocking inside agent_settled and without nested coordinator locks.
        void Promise.resolve(deps.prompt(text, { sessionId })).catch(() => {
          clearPendingBrainContinuation(sessionId);
        });
        return;
      }
      await deps.prompt(text, { sessionId });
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
  await context.start();
  console.log("[app-diag] init-pipeline stage=4 DONE");

  console.log("[app-diag] init-pipeline stage=5 ENTER (ProfileOptions)");
  let profilePackageJson: string | undefined;
  const { resolvedProfile, profileOptions } = await deps.setupProfileOptions({ env: process.env });
  if (process.env.APP_INSTALL_DEFAULT_PI === "1" && (profileOptions as { profileDir?: string })?.profileDir) {
    void deps.ensureDefaultNinsorPackages?.({ profileDir: (profileOptions as { profileDir: string }).profileDir })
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
    ninsorAgentHome: deps.ninsorAgentHome, emitPluginEvent: deps.emitPluginEvent,
    setProfileNinsorResourcePaths: deps.setProfileNinsorResourcePaths,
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

  console.log("[app-diag] init-pipeline stage=6.6 ENTER (initNinsorUserExtensions)");
  deps.state.userExtensionResult = await deps.initNinsorUserExtensions({
    state: deps.state, cwd: deps.cwd(),
    emitPluginEvent: deps.emitPluginEvent,
  });
  console.log("[app-diag] init-pipeline stage=6.6 DONE");

  console.log("[app-diag] init-pipeline stage=7 ENTER (computeActiveAdapterIds + initSession)");
  const activeAdapterIds = deps.computeActiveAdapterIds({ state: deps.state });
  await deps.injectSystemPromptSections({
    cwd: deps.cwd(), context: deps.state.context!, ninsorAgentResources: deps.ninsorAgentResources,
    describeCompatibilityAdapterCommandsMarkdown: deps.describeCompatibilityAdapterCommandsMarkdown,
    activeAdapterIds,
  });
  await deps.initSession({
    state: deps.state, context, loader, cwd: deps.cwd(), modelRuntime, sessionPath: deps.sessionPath,
    emitPluginEvent: deps.emitPluginEvent, emitRendererEvent: deps.emitRendererEvent,
    emitNinsorSessionEvent: deps.emitNinsorSessionEvent, captureFileSnapshot: deps.captureFileSnapshot,
    sessionPresetSelection: deps.sessionPresetSelection,
    mountConfiguredAgentPreset: deps.mountConfiguredAgentPreset,
    startProfileWatchers: deps.startProfileWatchers,
    refreshMarketplaceNinsorResourcePaths: deps.refreshMarketplaceNinsorResourcePaths,
    configureNinsorExtensions: deps.configureNinsorExtensions,
    reportNinsorExtensionErrors: deps.reportNinsorExtensionErrors,
    syncMarketplaceNinsorExtensionStatuses: deps.syncMarketplaceNinsorExtensionStatuses,
    nativeNinsorResourcePaths: deps.nativeNinsorResourcePaths,
    persistNinsorSessionHeaderImpl: deps.persistNinsorSessionHeaderImpl,
    ninsorAgentSessionRuntime: deps.ninsorAgentSessionRuntime,
    publicQueueItems: deps.publicQueueItems,
    eventNamespace: deps.eventNamespace,
    canonicalEventNamespace: deps.canonicalEventNamespace,
    createAppRpcUiContext: deps.createAppRpcUiContext,
    questionAnswer: deps.questionAnswer,
    ninsorAgentHome: deps.ninsorAgentHome, ninsorAgentSessionDir: deps.ninsorAgentSessionDir,
    createTeamRunner: deps.createTeamRunner,
  });

  console.log("[app-diag] init-pipeline stage=7 DONE");
  console.log("[app-diag] init-pipeline stage=8 ENTER (emitPluginReadyEvent)");
  deps.emitPluginReadyEvent({ count: loader.list().length });
  console.log("[app-diag] init-pipeline stage=8 DONE");

  return context;
}

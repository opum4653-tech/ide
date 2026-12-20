/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { invalidateSessionsCache } from "./cache";
import { getMainPlatformHandlers, isAgentWorkerProcess } from "../../../../agentSlot/workerBridge";
import { disposeBrainHost } from "../../brain";
import { type AgentHostState } from "./stateShape";

let state: AgentHostState | null = null;

let emitPluginEventImpl: (type: string, payload: unknown) => void = () => undefined;
let piSessionRuntimeDisposeImpl: () => Promise<void> = async () => undefined;
let stopProfileWatchersImpl: () => void = () => undefined;
let disposeProfileTypertRegistrationsImpl: (values: Iterable<unknown>) => void = () => undefined;
let disposeActiveHookProcessesImpl: () => void = () => undefined;
let drainActiveHookProcessesImpl: () => Promise<void> = async () => undefined;

export interface InstallDisposeInternalDeps {
  state: AgentHostState;
  emitPluginEvent: (type: string, payload: unknown) => void;
  piSessionRuntimeDispose: () => Promise<void>;
  stopProfileWatchers: () => void;
  disposeProfileTypertRegistrations: (values: Iterable<unknown>) => void;
  disposeActiveHookProcesses: () => void;
  drainActiveHookProcesses: () => Promise<void>;
}

export function installDisposeInternal(deps: InstallDisposeInternalDeps): void {
  if (deps.state) state = deps.state;
  if (deps.emitPluginEvent) emitPluginEventImpl = deps.emitPluginEvent;
  if (deps.piSessionRuntimeDispose) piSessionRuntimeDisposeImpl = deps.piSessionRuntimeDispose;
  if (deps.stopProfileWatchers) stopProfileWatchersImpl = deps.stopProfileWatchers;
  if (deps.disposeProfileTypertRegistrations) disposeProfileTypertRegistrationsImpl = deps.disposeProfileTypertRegistrations;
  if (deps.disposeActiveHookProcesses) disposeActiveHookProcessesImpl = deps.disposeActiveHookProcesses;
  if (deps.drainActiveHookProcesses) drainActiveHookProcessesImpl = deps.drainActiveHookProcesses;
}

export function __resetDisposeInternalForTest(): void {
  state = null;
  emitPluginEventImpl = () => undefined;
  piSessionRuntimeDisposeImpl = async () => undefined;
  stopProfileWatchersImpl = () => undefined;
  disposeProfileTypertRegistrationsImpl = () => undefined;
  disposeActiveHookProcessesImpl = () => undefined;
  drainActiveHookProcessesImpl = async () => undefined;
}

export async function disposeInternal(): Promise<void> {
  if (!state) throw new Error("dispose-internal: not installed");

  disposeActiveHookProcessesImpl();
  await drainActiveHookProcessesImpl();

  const session = state.session;

  try {
    if (session) {
      state.context?.emit("pi/dispose", { sessionId: session.sessionId });
      emitPluginEventImpl("session/dispose", { sessionId: session.sessionId });

      invalidateSessionsCache();
    }
    await piSessionRuntimeDisposeImpl();
  } catch (error) {
    console.warn("[app] abort on dispose failed", error);
  }
  stopProfileWatchersImpl();
  await state.profileReloadPromise.catch(() => undefined);
  state.capabilityEventBridgeUnsubscribe?.();
  state.capabilityEventBridgeUnsubscribe = null;
  state.typertRegistryUnsubscribe?.();
  state.typertRegistryUnsubscribe = null;
  state.remoteDispatcher.clear();
  await state.presetSessionRuntime?.dispose().catch((error: unknown) => {
    console.warn("[app] preset runtime dispose failed", error);
  });
  state.presetSessionRuntime = null;
  state.profileRemoteContributions.clear();
  disposeProfileTypertRegistrationsImpl(state.profileTypertContributions.values());
  state.profileTypertContributions.clear();
  await state.loader?.dispose();
  await state.terminalRuntime?.dispose();
  state.terminalRuntime = null;
  await state.subprocessRuntime?.dispose();
  state.subprocessRuntime = null;
  await state.deepSeekCordisRuntime?.dispose();
  state.deepSeekCordisRuntime = null;
  state.deepSeekCordisSnapshot = null;
  await state.sessionEventLog?.flush();
  await disposeBrainHost().catch(() => undefined);
  state.sessionUnsubscribe = null;
  state.loader = null;
  state.sessionEventLog?.clear();
  state.eventSequence = 0;
  state.sessionSequences.clear();
  state.sessionEventLog = null;
  state.context = null;
  state.session = null;
  state.queueMirror = null;
  state.cwd = null;
  state.model = undefined;
  state.pluginState = null;
  state.pluginCommitGeneration = 0;
  state.lastPluginCommitTransactionId = undefined;
  state.lastPluginCommitMarker = undefined;
  state.modelRuntime = null;
  state.piResourceLoader = null;
  state.piMarketplaceResourcePaths.extensions = [];
  state.piMarketplaceResourcePaths.skills = [];
  state.piMarketplaceResourcePaths.prompts = [];
  state.piMarketplaceResourcePaths.themes = [];
  state.piMarketplaceAgentFiles = [];
  state.hookConfigs = [];
  state.piRefreshPromise = Promise.resolve();
  state.profileOptions = null;
  state.profileBundle = null;
  state.profilePackageJson = undefined;
  state.profilePackagePaths = [];
  state.baseProfile = null;
  state.activePluginProfile = null;
  state.storedLayers = [];
  state.profileReloadPromise = Promise.resolve();
  state.pluginReadiness = { phase: "idle", generation: 0 };
  state.runningTasks.clear();
  state.jobsRegistry.clear();
  for (const child of state.continuableSubagents.values()) {
    child.controller.abort();
    void child.session.abort().catch(() => undefined);
    child.unsubscribe();
    child.session.dispose();
  }
  await Promise.allSettled([...state.deepSeekAgents.values()].map((agent: any) => agent.dispose()));
  state.deepSeekAgents.clear();
  state.continuableSubagents.clear();
  state.hookPermissionSessionRules.clear();
  for (const request of state.pendingUiRequests.values()) request.resolve(undefined);
  state.pendingUiRequests.clear();
  state.extensionEditorText.clear();
  state.extensionToolsExpanded.clear();
  const { disposeAllManagedTerminals } = await import("../../tools/terminal/ptyStore");
  const { disposeAllDebugTargets } = await import("../../tools/debug/cdpClient");
  const { disposeAllInspirationSessions } = await import("../../subagents/common/runtime");
  const { disposeAllPostEditDiagnostics } = await import("../../tools/guard/postEditVerify");
  const { clearBackgroundSummarizers } = await import("../../context/compaction");
  disposeAllManagedTerminals();
  disposeAllDebugTargets();
  if (!isAgentWorkerProcess()) {
    const svc = getMainPlatformHandlers().getBrowserService?.() as { disposeAll?: () => void } | null | undefined;
    svc?.disposeAll?.();
  }
  disposeAllPostEditDiagnostics();
  clearBackgroundSummarizers();
  await disposeAllInspirationSessions();
}

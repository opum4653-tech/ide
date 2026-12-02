/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { SessionManager, SettingsManager, DefaultResourceLoader, ModelRuntime, type AgentSession } from "@earendil-works/pi-coding-agent";
import type { Model } from "@earendil-works/pi-ai";
import type { Context } from "@ninide/cordis";
import type { HandleSessionEventDeps } from "./handleSessionEvent";
import { buildSessionEventSubscriber } from "./handleSessionEvent";
import type { ProvideRpcUiContextDeps } from "./provideRpcUiContext";
import { provideRpcUiContext } from "./provideRpcUiContext";

import { type AgentHostState, type PiPromptContentPart } from "../stateShape";
import type { ElectronHarnessPluginLoader } from "../profile/loader";

export interface InitSessionDeps {
  state: AgentHostState;
  context: Context;
  loader: ElectronHarnessPluginLoader;
  cwd: string;
   
  modelRuntime: ModelRuntime | null;
   
  sessionPath?: string;
   
  emitPluginEvent: any;
  emitRendererEvent: any;
  emitPiSessionEvent: any;
  captureFileSnapshot: any;
   
  sessionPresetSelection: any;
  mountConfiguredAgentPreset: any;
  startProfileWatchers: any;
  refreshMarketplacePiResourcePaths: any;
  configurePiExtensions: any;
  reportPiExtensionErrors: any;
  syncMarketplacePiExtensionStatuses: any;
   
  nativePiResourcePaths: any;
   
  persistPiSessionHeaderImpl: any;
   
  piSessionRuntime: any;
   
  publicQueueItems: any;
   
  eventNamespace: any;
  canonicalEventNamespace: any;
   
  createNinIDERpcUiContext: any;
  piGeneration?: number;
  questionAnswer: any;
   
  piHome: () => string;
  piSessionDir: (cwd: string) => string;
   
  createTeamRunner: any;}

export async function initSession(deps: InitSessionDeps): Promise<string> {
  const {
    state,
    context,
    loader,
    cwd,
    modelRuntime,
    sessionPath,
    emitPluginEvent,
    emitRendererEvent,
    emitPiSessionEvent,
    captureFileSnapshot,
    sessionPresetSelection,
    mountConfiguredAgentPreset,
    startProfileWatchers,
    refreshMarketplacePiResourcePaths,
    configurePiExtensions,
    reportPiExtensionErrors,
    syncMarketplacePiExtensionStatuses,
    nativePiResourcePaths,
    persistPiSessionHeaderImpl,
    piSessionRuntime,
    publicQueueItems,
    eventNamespace,
    canonicalEventNamespace,
    createNinIDERpcUiContext,
    questionAnswer,
    piHome,
    piSessionDir,
    createTeamRunner,
  } = deps;

  const persistedPresetId = await sessionPresetSelection(sessionPath);
  const mountedPresetId = await mountConfiguredAgentPreset(cwd, context, loader, persistedPresetId);

  await startProfileWatchers();
  await refreshMarketplacePiResourcePaths();
  configurePiExtensions(state.profilePiExtensions);

  const piResourceLoader = new DefaultResourceLoader({
    cwd,
    agentDir: piHome(),
    ...nativePiResourcePaths(),
    additionalExtensionPaths: state.piExtensionPaths,
    extensionFactories: state.piExtensionFactories,
    agentsFilesOverride: (base) => ({
      agentsFiles: [...base.agentsFiles, ...state.piMarketplaceAgentFiles.map((file) => ({ ...file }))],
    }),
    systemPromptOverride: (base) => {
      const prompt = state.context?.get("systemPrompt") as { render?: () => string } | undefined;
      const contributed = prompt?.render?.() ?? "";
      const presetPrompt = state.presetSessionRuntime?.renderSystemPrompt() ?? "";
      return [base, contributed, presetPrompt].filter((value): value is string => Boolean(value?.trim())).join("\n\n") || undefined;
    },
  });

  let session: AgentSession;
  try {
    await piResourceLoader.reload();
    state.piResourceLoader = piResourceLoader;

    session = await piSessionRuntime.create({
      cwd,
      agentDir: piHome(),
      modelRuntime: modelRuntime ?? undefined,
      sessionManager: sessionPath
        ? SessionManager.open(sessionPath, undefined, cwd)
        : SessionManager.create(cwd, piSessionDir(cwd)),

      settingsManager: SettingsManager.create(cwd, piHome()),
      resourceLoader: piResourceLoader,
    });
    if (!sessionPath) {
      await persistPiSessionHeaderImpl(session);
      const { invalidateSessionsCache } = await import("../cache");
      invalidateSessionsCache();
    }
  } catch (error) {
    await state.presetSessionRuntime?.dispose().catch(() => undefined);
    state.presetSessionRuntime = null;
    throw error;
  }

  reportPiExtensionErrors();
  await syncMarketplacePiExtensionStatuses(state);

  state.session = session;
  state.model = session.model;
  if (!sessionPath) {
    session.sessionManager.appendCustomEntry("ninide/agent-preset", { id: mountedPresetId, version: 1 });
  }
  state.queueMirror = [];
  context.provide("teamRunner", createTeamRunner(modelRuntime as ModelRuntime, cwd, () => state.model));
  context.provide("piSessionRaw", session);
  context.provide("piExtensionApi", session);

  const uiContext = provideRpcUiContext({
    context,
    session,
    state,
    emitPluginEvent,
    emitRendererEvent,
    questionAnswer,
    createNinIDERpcUiContext,
    piGeneration: state.piGeneration,
  });

  for (const entry of piResourceLoader.getExtensions().runtime.pendingProviderRegistrations ?? []) {
    state.providerRegistry.set(entry.name, {
      id: entry.name,
      source: "pi-extension",
      extensionPath: entry.extensionPath,
      registeredAt: Date.now(),
    });
  }

  state.extensionsBound = session
    .bindExtensions({ uiContext, mode: "rpc" })
    .catch((err) => {
      console.warn("[ninide] bindExtensions failed", err);
    });

  context.emit("pi/ready", { sessionId: session.sessionId, cwd });
  emitPluginEvent("session/created", { sessionId: session.sessionId, cwd });

  const handler = buildSessionEventSubscriber({
    state,
    context,
    publicQueueItems: publicQueueItems as any,
    captureFileSnapshot,
    emitPluginEvent,
    emitRendererEvent,
    emitPiSessionEvent,
    eventNamespace,
    canonicalEventNamespace,
  } as unknown as HandleSessionEventDeps);
  state.sessionUnsubscribe = piSessionRuntime.subscribe(
    handler as unknown as (event: unknown, session: AgentSession) => void,
  );

  try {
    if (!session.sessionManager.getSessionName()) session.setSessionName("NinIDE");
  } catch {
     
  }

  return session.sessionId;
}

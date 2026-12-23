/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { SessionManager, SettingsManager, DefaultResourceLoader, ModelRuntime, type AgentSession } from "@earendil-works/pi-coding-agent";
import type { Model } from "@earendil-works/pi-ai";
import type { Context } from "@app/cordis";
import { product } from "@app/product";
import type { HandleSessionEventDeps } from "./handleSessionEvent";
import { buildSessionEventSubscriber } from "./handleSessionEvent";
import { resolveRoleModel } from "./modelRouting";
import type { ProvideRpcUiContextDeps } from "./provideRpcUiContext";
import { provideRpcUiContext } from "./provideRpcUiContext";
import { readAgentDefaults } from "../piResources/config";
import { normalizeRuntimeModelReasoning, type ModelLikeForReasoning } from "../context/modelReasoning";
import { warmWorkspaceIndexes } from "../search/warmup";
import { buildSessionBaseToolsOverride } from "../workspace/remoteExecution";
import { getAgentRuntimeConfig, onAgentRuntimeConfigChange } from "../../../../../../packages/agents/main/src/core/agentRuntimeConfig";

import { type AgentHostState, type PiPromptContentPart } from "../../../../../../packages/agents/main/src/core/stateShape";
import type { ElectronHarnessPluginLoader } from "../plugins/profile/loader";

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
   
  createAppRpcUiContext: any;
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
    createAppRpcUiContext,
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
    systemPromptOverride: () => `You are ${product.nameShort}, an AI coding assistant in ${cwd}.`,
  });

  let session: AgentSession;
  try {
    await piResourceLoader.reload();
    state.piResourceLoader = piResourceLoader;

    const sessionManager = sessionPath
      ? SessionManager.open(sessionPath, undefined, cwd)
      : SessionManager.create(cwd, piSessionDir(cwd));
    const targetSessionId = sessionManager.getSessionId?.() ?? "";
    const baseToolsOverride = buildSessionBaseToolsOverride(targetSessionId, cwd);

    session = await piSessionRuntime.create({
      cwd,
      agentDir: piHome(),
      modelRuntime: modelRuntime ?? undefined,
      sessionManager,

      settingsManager: SettingsManager.create(cwd, piHome()),
      resourceLoader: piResourceLoader,
      baseToolsOverride: baseToolsOverride as never,
    });
    if (!sessionPath) {
      await persistPiSessionHeaderImpl(session);
      const { invalidateSessionsCache } = await import("../../../../../../packages/agents/main/src/core/cache");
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
  normalizeRuntimeModelReasoning(session.model as unknown as ModelLikeForReasoning);
  state.model = session.model;
  if (!sessionPath) {
    try {
      const defaults = await readAgentDefaults();
      if (modelRuntime) {
        const preferred = await resolveRoleModel(modelRuntime, "coordinator", session.model);
        if (preferred) {
          normalizeRuntimeModelReasoning(preferred as unknown as ModelLikeForReasoning);
        }
        if (preferred && (preferred.provider !== session.model?.provider || preferred.id !== session.model?.id)) {
          await session.setModel(preferred);
          state.model = preferred;
        }
      }
      if (defaults.defaultThinkingLevel) {
        (session.setThinkingLevel as (lvl: unknown, opts?: { persist?: boolean }) => void)(
          defaults.defaultThinkingLevel,
          { persist: true },
        );
        emitRendererEvent("pi://thinking-level-update", {
          sessionId: session.sessionId,
          level: session.thinkingLevel,
        });
      }
    } catch {
      // keep session default model when preferred default resolution fails
    }
    session.sessionManager.appendCustomEntry("app/agent-preset", { id: mountedPresetId, version: 1 });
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
    createAppRpcUiContext,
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

  state.extensionsBound = session.bindExtensions({ uiContext, mode: "rpc" });
  await state.extensionsBound;

  context.emit("pi/ready", { sessionId: session.sessionId, cwd });
  emitPluginEvent("session/created", { sessionId: session.sessionId, cwd });
  warmWorkspaceIndexes(cwd);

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
  try {
    session.setAutoRetryEnabled?.(getAgentRuntimeConfig().autoRetryOnFailure);
  } catch {
    // non-fatal if underlying session stub omits setAutoRetryEnabled
  }
  const unsubscribeRuntimeConfigSync = onAgentRuntimeConfigChange((cfg) => {
    try {
      session.setAutoRetryEnabled?.(cfg.autoRetryOnFailure);
    } catch {
      // ignore if session already disposed
    }
  });

  const unsubscribeSessionRuntime = piSessionRuntime.subscribe(
    handler as unknown as (event: unknown, session: AgentSession) => void,
  );
  state.sessionUnsubscribe = () => {
    unsubscribeRuntimeConfigSync();
    unsubscribeSessionRuntime?.();
  };

  try {
    if (!session.sessionManager.getSessionName()) session.setSessionName("App");
  } catch {
     
  }

  return session.sessionId;
}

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
import { readAgentDefaults } from "../ninsorAgentResources/config";
import { normalizeRuntimeModelReasoning, type ModelLikeForReasoning } from "../context/modelReasoning";
import { warmWorkspaceIndexes } from "../search/warmup";
import { buildSessionBaseToolsOverride } from "../workspace/remoteExecution";
import { getAgentRuntimeConfig, onAgentRuntimeConfigChange } from "../../../../platform/agent/node/host/core/agentRuntimeConfig";

import { type AgentHostState, type NinsorAgentPromptContentPart } from "../../../../platform/agent/node/host/core/stateShape";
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
  emitNinsorSessionEvent: any;
  captureFileSnapshot: any;
   
  sessionPresetSelection: any;
  mountConfiguredAgentPreset: any;
  startProfileWatchers: any;
  refreshMarketplaceNinsorResourcePaths: any;
  configureNinsorExtensions: any;
  reportNinsorExtensionErrors: any;
  syncMarketplaceNinsorExtensionStatuses: any;
   
  nativeNinsorResourcePaths: any;
   
  persistNinsorSessionHeaderImpl: any;
   
  ninsorAgentSessionRuntime: any;
   
  publicQueueItems: any;
   
  eventNamespace: any;
  canonicalEventNamespace: any;
   
  createAppRpcUiContext: any;
  ninsorAgentGeneration?: number;
  questionAnswer: any;
   
  ninsorAgentHome: () => string;
  ninsorAgentSessionDir: (cwd: string) => string;
   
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
    emitNinsorSessionEvent,
    captureFileSnapshot,
    sessionPresetSelection,
    mountConfiguredAgentPreset,
    startProfileWatchers,
    refreshMarketplaceNinsorResourcePaths,
    configureNinsorExtensions,
    reportNinsorExtensionErrors,
    syncMarketplaceNinsorExtensionStatuses,
    nativeNinsorResourcePaths,
    persistNinsorSessionHeaderImpl,
    ninsorAgentSessionRuntime,
    publicQueueItems,
    eventNamespace,
    canonicalEventNamespace,
    createAppRpcUiContext,
    questionAnswer,
    ninsorAgentHome,
    ninsorAgentSessionDir,
    createTeamRunner,
  } = deps;

  const persistedPresetId = await sessionPresetSelection(sessionPath);
  const mountedPresetId = await mountConfiguredAgentPreset(cwd, context, loader, persistedPresetId);

  await startProfileWatchers();
  await refreshMarketplaceNinsorResourcePaths();
  configureNinsorExtensions(state.profileNinsorExtensions);

  const ninsorAgentResourceLoader = new DefaultResourceLoader({
    cwd,
    agentDir: ninsorAgentHome(),
    ...nativeNinsorResourcePaths(),
    additionalExtensionPaths: state.ninsorAgentExtensionPaths,
    extensionFactories: state.ninsorAgentExtensionFactories,
    agentsFilesOverride: (base) => ({
      agentsFiles: [...base.agentsFiles, ...state.ninsorAgentMarketplaceAgentFiles.map((file) => ({ ...file }))],
    }),
    systemPromptOverride: () => `You are ${product.nameShort}, an AI coding assistant in ${cwd}.`,
  });

  let session: AgentSession;
  try {
    await ninsorAgentResourceLoader.reload();
    state.ninsorAgentResourceLoader = ninsorAgentResourceLoader;

    const sessionManager = sessionPath
      ? SessionManager.open(sessionPath, undefined, cwd)
      : SessionManager.create(cwd, ninsorAgentSessionDir(cwd));
    const targetSessionId = sessionManager.getSessionId?.() ?? "";
    const baseToolsOverride = buildSessionBaseToolsOverride(targetSessionId, cwd);

    session = await ninsorAgentSessionRuntime.create({
      cwd,
      agentDir: ninsorAgentHome(),
      modelRuntime: modelRuntime ?? undefined,
      sessionManager,

      settingsManager: SettingsManager.create(cwd, ninsorAgentHome()),
      resourceLoader: ninsorAgentResourceLoader,
      baseToolsOverride: baseToolsOverride as never,
    });
    if (!sessionPath) {
      await persistNinsorSessionHeaderImpl(session);
      const { invalidateSessionsCache } = await import("../../../../platform/agent/node/host/core/cache");
      invalidateSessionsCache();
    }
  } catch (error) {
    await state.presetSessionRuntime?.dispose().catch(() => undefined);
    state.presetSessionRuntime = null;
    throw error;
  }

  reportNinsorExtensionErrors();
  await syncMarketplaceNinsorExtensionStatuses(state);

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
  context.provide("ninsorAgentSessionRaw", session);
  context.provide("ninsorAgentExtensionApi", session);

  const uiContext = provideRpcUiContext({
    context,
    session,
    state,
    emitPluginEvent,
    emitRendererEvent,
    questionAnswer,
    createAppRpcUiContext,
    ninsorAgentGeneration: state.ninsorAgentGeneration,
  });

  for (const entry of ninsorAgentResourceLoader.getExtensions().runtime.pendingProviderRegistrations ?? []) {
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
    emitNinsorSessionEvent,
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

  const unsubscribeSessionRuntime = ninsorAgentSessionRuntime.subscribe(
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

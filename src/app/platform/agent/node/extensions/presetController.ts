/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Context } from "@app/cordis";
import { type AgentHostState } from "../agent/stateShape";

let state: AgentHostState | null = null;

let emitPluginEventImpl: (type: string, payload: unknown) => void = () => undefined;
let listAgentPresetsImpl: (cwd: string) => Promise<any[]> = async () => [];
let readAgentPresetDefaultsImpl: () => Promise<{ default?: string } | undefined> = async () => undefined;
let writeAgentPresetDefaultImpl: (defaultId?: string) => Promise<void> = async () => undefined;
let readAgentPresetImpl: (presetId: string, cwd: string) => Promise<string> = async () => "";
let createPresetSessionRuntimeImpl: (opts: any) => any = () => undefined;
let pluginLifecycleQueueImpl: { enqueue: <T>(kind: string, target: string, op: (tx: any) => Promise<T>) => Promise<T> } | null = null;
let sessionHasConversationImpl: (entries: any[]) => boolean = () => false;
let ninsorAgentRuntimeCoordinatorReloadImpl: (reason: string) => Promise<void> = async () => undefined;

export interface InstallAgentPresetRuntimeDeps {
  state: AgentHostState;
  emitPluginEvent: (type: string, payload: unknown) => void;
  listAgentPresets: (cwd: string) => Promise<any[]>;
  readAgentPresetDefaults: () => Promise<{ default?: string } | undefined>;
  writeAgentPresetDefault: (defaultId?: string) => Promise<void>;
  readAgentPreset: (presetId: string, cwd: string) => Promise<string>;
   
  createPresetSessionRuntime: (opts: any) => any;
  pluginLifecycleQueue: {
    enqueue: <T>(kind: string, target: string, op: (tx: any) => Promise<T>) => Promise<T>;
  };
  sessionHasConversation: (entries: any[]) => boolean;
  ninsorAgentRuntimeCoordinatorReload: (reason: string) => Promise<void>;
}

export function installAgentPresetRuntime(deps: InstallAgentPresetRuntimeDeps): void {
  if (deps.state) state = deps.state;
  if (deps.emitPluginEvent) emitPluginEventImpl = deps.emitPluginEvent;
  if (deps.listAgentPresets) listAgentPresetsImpl = deps.listAgentPresets;
  if (deps.readAgentPresetDefaults) readAgentPresetDefaultsImpl = deps.readAgentPresetDefaults;
  if (deps.writeAgentPresetDefault) writeAgentPresetDefaultImpl = deps.writeAgentPresetDefault;
  if (deps.readAgentPreset) readAgentPresetImpl = deps.readAgentPreset;
  if (deps.createPresetSessionRuntime) createPresetSessionRuntimeImpl = deps.createPresetSessionRuntime;
  if (deps.pluginLifecycleQueue) pluginLifecycleQueueImpl = deps.pluginLifecycleQueue;
  if (deps.sessionHasConversation) sessionHasConversationImpl = deps.sessionHasConversation;
  if (deps.ninsorAgentRuntimeCoordinatorReload) ninsorAgentRuntimeCoordinatorReloadImpl = deps.ninsorAgentRuntimeCoordinatorReload;
}

export function __resetAgentPresetRuntimeForTest(): void {
  state = null;
  emitPluginEventImpl = () => undefined;
  listAgentPresetsImpl = async () => [];
  readAgentPresetDefaultsImpl = async () => undefined;
  writeAgentPresetDefaultImpl = async () => undefined;
  readAgentPresetImpl = async () => "";
  createPresetSessionRuntimeImpl = () => undefined;
  pluginLifecycleQueueImpl = null;
  sessionHasConversationImpl = () => false;
  ninsorAgentRuntimeCoordinatorReloadImpl = async () => undefined;
}

export async function mountConfiguredAgentPreset(
  cwd: string,
  hostContext: Context,
  hostLoader: any,
  selectedId?: string | null,
): Promise<string | null> {
  if (!state) throw new Error("agent-preset-runtime: not installed");

  const configured = selectedId === undefined ? await readAgentPresetDefaultsImpl() : undefined;
  const presetId = selectedId === undefined ? configured?.default?.trim() : selectedId;
  if (!presetId) return null;

  const preset = (await listAgentPresetsImpl(cwd)).find((entry: any) => entry.id === presetId);

  if (!preset) {
    console.warn(`[app-agent] configured preset "${presetId}" was not found; clearing stale default`);
    await writeAgentPresetDefaultImpl(undefined).catch(() => undefined);
    return null;
  }
  if (preset.broken) {
    console.warn(`[app-agent] configured preset "${presetId}" is broken: ${preset.broken}; clearing stale default`);
    await writeAgentPresetDefaultImpl(undefined).catch(() => undefined);
    return null;
  }

  const source = await readAgentPresetImpl(presetId, cwd);
  const runtime = createPresetSessionRuntimeImpl({
    hostContext,
    hostLoader,
    toolRegistry: state.toolRegistry,
    cwd,
  });
  try {
    await runtime.mount({ id: presetId, source, path: preset.path });
    state.presetSessionRuntime = runtime;
    emitPluginEventImpl("agent-preset/selected", { id: presetId, path: preset.path });
    return presetId;
  } catch (error) {
    await runtime.dispose().catch(() => undefined);
    throw error;
  }
}

export async function selectAgentPreset(id: string): Promise<{ id: string; path: string }> {
  if (!state) throw new Error("agent-preset-runtime: not installed");
  if (!pluginLifecycleQueueImpl) throw new Error("agent-preset-runtime: queue not installed");

  const requestedId = id.trim();
  if (!requestedId) throw new Error("agent-presets: preset id must be non-empty");
  return pluginLifecycleQueueImpl.enqueue("plugin-reload", `agent-preset:${requestedId}`, async (transaction) => {
    const session = state!.session;
    const hostContext = state!.context;
    const hostLoader = state!.loader;
    const cwd = state!.cwd;
    if (!session || !hostContext || !hostLoader || !cwd) {
      throw new Error("agent-presets: Pi session is not initialized");
    }

    if (state!.presetSessionRuntime?.id === requestedId) {
      const current = (await listAgentPresetsImpl(cwd)).find((entry: any) => entry.id === requestedId);
      if (!current) throw new Error(`agent-presets: preset "${requestedId}" was not found`);
      return { id: requestedId, path: current.path };
    }

    if (sessionHasConversationImpl(session.sessionManager.getEntries())) {
      throw new Error("agent-presets: preset selection is only allowed before the first conversation turn");
    }
    const preset = (await listAgentPresetsImpl(cwd)).find((entry: any) => entry.id === requestedId);
    if (!preset) throw new Error(`agent-presets: preset "${requestedId}" was not found`);
    if (preset.broken) throw new Error(`agent-presets: preset "${requestedId}" is broken: ${preset.broken}`);
    const source = await readAgentPresetImpl(requestedId, cwd);
    const previous = state!.presetSessionRuntime;
    const candidate = createPresetSessionRuntimeImpl({
      hostContext,
      hostLoader,
      toolRegistry: state!.toolRegistry,
      cwd,
    });

    transaction.phase("prepare", "agent-preset");
    await session.waitForIdle();
    await candidate.mount({ id: requestedId, source, path: preset.path });
    state!.presetSessionRuntime = candidate;
    try {
      transaction.phase("pi", "agent-preset");
      await ninsorAgentRuntimeCoordinatorReloadImpl("agent-preset-switch");
      session.sessionManager.appendCustomEntry("agent-preset/selected", { agentPreset: requestedId, version: 1 });
      await previous?.dispose();
      emitPluginEventImpl("agent-preset/selected", { id: requestedId, path: preset.path });
      return { id: requestedId, path: preset.path };
    } catch (error) {
      state!.presetSessionRuntime = previous;
      await candidate.dispose().catch(() => undefined);
      try {
        transaction.phase("rollback", "agent-preset");
        await ninsorAgentRuntimeCoordinatorReloadImpl("agent-preset-rollback");
      } catch (rollbackError) {
        console.warn("[app] failed to reload previous agent preset after switch failure", rollbackError);
      }
      throw new Error(
        `agent-presets: failed to select "${requestedId}": ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  });
}

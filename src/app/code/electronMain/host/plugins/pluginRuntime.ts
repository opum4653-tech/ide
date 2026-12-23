/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  composeRendererPluginBootGraph,
  type RendererPluginBootGraph,
  type RendererPluginManifestEntry,
} from "@app/plugin-host";

import { type AgentHostState } from "../../../../../../packages/agents/main/src/core/stateShape";

export type DiscoverRendererPluginManifest = () => Promise<RendererPluginManifestEntry[]>;

export async function getStoredPluginState(state: AgentHostState) {
  if (!state.pluginState) return {};
  return state.pluginState.read();
}

export async function listRendererPluginEntries(
  state: AgentHostState,
  discoverRendererPluginManifest: DiscoverRendererPluginManifest,
): Promise<RendererPluginManifestEntry[]> {
  return (await discoverRendererPluginManifest()).map(({ moduleUrl: _moduleUrl, ...entry }) => entry);
}

export async function rendererPluginBootGraph(
  state: AgentHostState,
  discoverRendererPluginManifest: DiscoverRendererPluginManifest,
): Promise<RendererPluginBootGraph> {
  return composeRendererPluginBootGraph(await discoverRendererPluginManifest());
}

export async function resolveRendererPluginModule(
  state: AgentHostState,
  moduleKey: string,
  discoverRendererPluginManifest: DiscoverRendererPluginManifest,
): Promise<string> {
  let entry = (await discoverRendererPluginManifest()).find((candidate) => candidate.moduleKey === moduleKey);
  if (!entry) {
    await state.profileReloadPromise.catch(() => undefined);
    entry = (await discoverRendererPluginManifest()).find((candidate) => candidate.moduleKey === moduleKey);
  }
  if (!entry?.moduleUrl) throw new Error(`app-renderer: unknown module key ${moduleKey}`);
  const url = new URL(entry.moduleUrl);
  if (url.protocol !== "file:") throw new Error(`app-renderer: unsupported module URL protocol ${url.protocol}`);
  return url.pathname;
}

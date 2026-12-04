/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Context } from "@ninide/cordis";
import {
  composePluginPatches,
  ninidePluginManifestSchema,
  serializeHarnessTrack,
  validateNinIDEPluginManifest,
  type PluginBundle,
  type PluginEntryOptions,
  type PluginPatch,
  type PluginProfile,
  type NinIDEPluginManifest,
} from "@ninide/plugin-host";
import { createNinIDEProfile } from "@ninide/bundle-base";

import { type AgentHostState } from "../mainAgent/core/stateShape";
import { deepSeekCoreRuntimeEntries, syncDeepSeekCordisRuntime } from "../providers/deepseek/cordisRuntime";
import { readOverridePatches } from "../plugins/profile/overridePatches";
import { composeHostRunnerEntries } from "../providers/deepseek/hostRunnerEntries";
import type { ElectronHarnessPluginLoader } from "../plugins/profile/loader";
import { ensureTypertReady } from "../permissions/workbenchScope";
import { resolveDshCoreExtensionPaths } from "./dshCoreExtensionPaths";

export interface InitDeepSeekDeps {
  state: AgentHostState;
  context: Context;
   
  loader: ElectronHarnessPluginLoader;
   
  profileBundle: PluginBundle | undefined;
   
  baseUrl: string;
  emitPluginEvent: (type: string, payload: unknown) => void;
}

export const DEEPSEEK_CORE_CAPABILITY_PACKAGES = [
  "@deepseek-ai/dsh-commands",
  "@deepseek-ai/dsh-goal",
  "@deepseek-ai/dsh-file-reference",
  "@deepseek-ai/dsh-host-plugin-inventory",
  "@deepseek-ai/dsh-message-feedback",
  "@deepseek-ai/dsh-session-reference",
] as const;

export const coreCapabilityManifests: readonly NinIDEPluginManifest[] = DEEPSEEK_CORE_CAPABILITY_PACKAGES.map((packageName) =>
  validateNinIDEPluginManifest({
    schema: ninidePluginManifestSchema,
    id: packageName,
    packageName,
    version: "0.0.0",
    description: `DSH core capability package: ${packageName}`,
    tracks: [{ kind: "harness", source: packageName }],
  }),
);

export function profileEntriesFromManifests(
  manifests: readonly NinIDEPluginManifest[],
): PluginEntryOptions[] {
  const rows: PluginEntryOptions[] = [];
  for (const manifest of manifests) {
    for (const track of serializeHarnessTrack(manifest)) {
      rows.push({
        id: track.id,
        name: track.name,
        ...(track.inject ? { inject: [...track.inject] } : {}),
        ...(track.disabled !== undefined ? { disabled: track.disabled } : {}),
      });
    }
  }
  return rows;
}

export async function initDeepSeek(deps: InitDeepSeekDeps): Promise<void> {
  const { state, loader, profileBundle, emitPluginEvent } = deps;

  const dshCorePaths = resolveDshCoreExtensionPaths(state);
  if (state.dshCoreExtensionPathsOverride.length === 0 && dshCorePaths.length > 0) {
    state.dshCoreExtensionPathsOverride = [...dshCorePaths];
  }

  state.piExtensionOverrides = state.piExtensionOverrides ?? {};
  let storedLayers: PluginPatch[][] = [];
  if (state.pluginState) {
    try {
      storedLayers = await state.pluginState.composePatches();
    } catch (error) {
      console.warn("[ninide] failed to load stored plugin overrides", error);
    }
  }
  const baseProfile = createNinIDEProfile();
  state.storedLayers = storedLayers;
  state.baseProfile = baseProfile;
  const overrideLayers = await readOverridePatches();

  const coreEntries = profileEntriesFromManifests(coreCapabilityManifests);

  const userOnlyProfile: PluginProfile = {
    entries: composeHostRunnerEntries(
      baseProfile.entries,
      profileBundle?.entries ?? [],
      [],
    ),
    patches: [
      ...(baseProfile.patches ?? []),
      ...(profileBundle?.patches ?? []),
      ...storedLayers,
      ...(overrideLayers ?? []),
    ],
  };
  const fullProfile: PluginProfile = {
    entries: composeHostRunnerEntries(
      baseProfile.entries,
      profileBundle?.entries ?? [],
      coreEntries,
    ),
    patches: userOnlyProfile.patches,
  };

  try {
    await loader.loadProfile(userOnlyProfile);
    state.activePluginProfile = fullProfile;
    await syncDeepSeekCordisRuntime(
      deepSeekCoreRuntimeEntries(composePluginPatches(fullProfile.entries, fullProfile.patches ?? [])),
    );
  } catch (error) {
    emitPluginEvent("plugin/failed", { id: "ninide-core", error: String(error) });
    throw error;
  }
  await ensureTypertReady();
}

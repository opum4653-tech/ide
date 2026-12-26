/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Context } from "@app/cordis";
import {
  composePluginPatches,
  appPluginManifestSchema,
  serializeHarnessTrack,
  validateAppPluginManifest,
  type PluginBundle,
  type PluginEntryOptions,
  type PluginPatch,
  type PluginProfile,
  type AppPluginManifest,
} from "@app/pluginHost";
import { createAppProfile } from "@app/bundleBase";

import { type AgentHostState } from "../../../../platform/agent/node/host/core/stateShape";
import { deepSeekCoreRuntimeEntries, syncDeepSeekCordisRuntime } from "../providers/deepseek/cordisRuntime";
import { readOverridePatches } from "../plugins/profile/overridePatches";
import { composeHostRunnerEntries } from "../providers/deepseek/hostRunnerEntries";
import type { ElectronHarnessPluginLoader } from "../plugins/profile/loader";
import { ensureTypertReady } from "../permissions/workbenchScope";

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

export const coreCapabilityManifests: readonly AppPluginManifest[] = DEEPSEEK_CORE_CAPABILITY_PACKAGES.map((packageName) =>
  validateAppPluginManifest({
    schema: appPluginManifestSchema,
    id: packageName,
    packageName,
    version: "0.0.0",
    description: `DSH core capability package: ${packageName}`,
    tracks: [{ kind: "harness", source: packageName }],
  }),
);

export function profileEntriesFromManifests(
  manifests: readonly AppPluginManifest[],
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

  state.ninsorAgentExtensionOverrides = state.ninsorAgentExtensionOverrides ?? {};
  let storedLayers: PluginPatch[][] = [];
  if (state.pluginState) {
    try {
      storedLayers = await state.pluginState.composePatches();
    } catch (error) {
      console.warn("[app] failed to load stored plugin overrides", error);
    }
  }
  const baseProfile = createAppProfile();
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
    // A user or marketplace plugin may need a service this host does not provide.
    // Skip those entries and keep the rest of the profile loadable.
    let profile = userOnlyProfile;
    for (let attempt = 0; ; attempt += 1) {
      try {
        await loader.loadProfile(profile);
        break;
      } catch (error) {
        const message = String(error);
        const unresolved = /unresolved inject dependencies for (.+)$/u.exec(message);
        if (!unresolved || attempt >= 16) throw error;
        const blocked = new Set(
          unresolved[1]
            .split("; ")
            .map((part) => part.split(" <- ")[0]?.trim() ?? "")
            .filter(Boolean),
        );
        const composed = composePluginPatches(profile.entries, profile.patches ?? []);
        const kept = composed.filter((entry) => !blocked.has(String(entry.id ?? "")));
        if (kept.length === composed.length) throw error;
        emitPluginEvent("plugin/skipped", { ids: [...blocked], error: message });
        profile = { entries: kept, patches: [] };
      }
    }
    state.activePluginProfile = fullProfile;
    await syncDeepSeekCordisRuntime(
      deepSeekCoreRuntimeEntries(composePluginPatches(fullProfile.entries, fullProfile.patches ?? [])),
    );
  } catch (error) {
    emitPluginEvent("plugin/failed", { id: "app-core", error: String(error) });
    throw error;
  }
  await ensureTypertReady();
}

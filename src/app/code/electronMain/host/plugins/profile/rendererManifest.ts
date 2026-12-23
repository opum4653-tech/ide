/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  discoverRendererPluginEntries,
  type RendererPluginManifestEntry,
} from "@app/plugin-host";
import { appDeepSeekRendererEntries } from "@app/bundle-base";

import { type AgentHostState } from "../../../../../../../packages/agents/main/src/core/stateShape";
import { artifactPackageJsonByName } from "./paths";
import { createProfileArtifactResolvers } from "../../workspace/profileArtifactResolution";

export type ProfileArtifactModuleUrl = (path: string) => string;

export async function discoverRendererPluginManifest(
  state: AgentHostState,
  profileArtifactModuleUrl: ProfileArtifactModuleUrl,
): Promise<RendererPluginManifestEntry[]> {
  const cached = state.rendererPluginManifestCache;
  if (cached && cached.generation === state.profileArtifactGeneration) return cached.promise;
  const generation = state.profileArtifactGeneration;
  const promise = discoverRendererPluginManifestUncached(state, profileArtifactModuleUrl);
  state.rendererPluginManifestCache = { generation, promise };
  try {
    return await promise;
  } catch (error) {
    if (state.rendererPluginManifestCache?.promise === promise) state.rendererPluginManifestCache = null;
    throw error;
  }
}

export async function discoverRendererPluginManifestUncached(
  state: AgentHostState,
  profileArtifactModuleUrl: ProfileArtifactModuleUrl,
): Promise<RendererPluginManifestEntry[]> {
  const loader = state.loader;
  if (!loader) return [];
  const additionalPackageJson = await artifactPackageJsonByName(state.profilePackagePaths, state.cwd);
  const additionalPackages = [...additionalPackageJson.keys()];
  const resolvers = createProfileArtifactResolvers({
    packageJsonByName: additionalPackageJson,
    profilePackageJson: state.profilePackageJson,
  });
  const discovered = await discoverRendererPluginEntries(
    [...loader.entries()].map((entry) => entry.options),
    {
      additionalPackages,
      resolvePackageJson: resolvers.resolvePackageJson,
      resolveModule: async (specifier, packageJson) => profileArtifactModuleUrl(await resolvers.resolveModule(specifier, packageJson)),
    },
  );
  const existing = new Set(discovered.map((entry) => entry.id));
  const builtinClientEntries: RendererPluginManifestEntry[] = appDeepSeekRendererEntries.map((entry) => ({
    id: entry.id,
    moduleId: entry.name,
    moduleKey: entry.id,
    name: entry.name,
    ...(Array.isArray(entry.inject) ? { inject: [...entry.inject] } : {}),
    moduleUrl: `app:static/${entry.id}`,
  }));
  return [...discovered, ...builtinClientEntries.filter((entry) => !existing.has(entry.id))];
}

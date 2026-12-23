/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  discoverRemoteManifestEntries,
  serializeRemoteContribution,
} from "@app/plugin-host";

import { type AgentHostState } from "../../../../../../../packages/agents/main/src/core/stateShape";
import { artifactPackageJsonByName } from "./paths";
import { createProfileArtifactResolvers } from "../../workspace/profileArtifactResolution";

export type ProfileArtifactModuleUrl = (path: string) => string;

export async function discoverProfileRemoteContributionsImpl(
  state: AgentHostState,
  profileArtifactModuleUrl: ProfileArtifactModuleUrl,
): Promise<Map<string, unknown>> {
  const additionalPackageJson = await artifactPackageJsonByName(state.profilePackagePaths, state.cwd);
  const additionalPackages = [...additionalPackageJson.keys()];
  if (additionalPackages.length === 0) return new Map();

  const resolvers = createProfileArtifactResolvers({
    packageJsonByName: additionalPackageJson,
    profilePackageJson: state.profilePackageJson,
  });
  const entries = await discoverRemoteManifestEntries({
    additionalPackages,
    resolvePackageJson: resolvers.resolvePackageJson,
    resolveModule: async (specifier, packageJson) => {
      const resolved = await resolvers.resolveModule(specifier, packageJson);
      return profileArtifactModuleUrl(resolved);
    },
  });

  const contributions = new Map<string, unknown>();
  for (const entry of entries) {
    if (!entry.moduleUrl) continue;
    try {
      const url = new URL(entry.moduleUrl);
      const module = await import(url.href) as Record<string, unknown>;
      const value = module.TYPERT_REMOTE ?? module.default;
      if (!value) continue;
      const serialized = serializeRemoteContribution(value) as { package?: string };
      const packageName = serialized.package ?? entry.packageName;
      contributions.set(packageName, serialized);
    } catch {

    }
  }
  return contributions;
}

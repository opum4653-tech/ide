/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as piResources from "../../pi/piResources";
import { discoverHookConfigs } from "../../core/agentHooks";
import { type AgentHostState } from "../../../../../../../packages/agents/main/src/core/stateShape";

let state: AgentHostState | null = null;
let isPathWithinImpl: (root: string, candidate: string) => boolean = () => false;
let toModuleUrlImpl: (path: string) => string = (p) => p;

export interface InstallProfileResourcePathsDeps {
  state: AgentHostState;
   
  isPathWithin: (root: string, candidate: string) => boolean;
   
  toModuleUrl: (path: string) => string;
}

export function installProfileResourcePaths(deps: InstallProfileResourcePathsDeps): void {
  if (deps.state) state = deps.state;
  if (deps.isPathWithin) isPathWithinImpl = deps.isPathWithin;
  if (deps.toModuleUrl) toModuleUrlImpl = deps.toModuleUrl;
}

export function __resetProfileResourcePathsForTest(): void {
  state = null;
  isPathWithinImpl = () => false;
  toModuleUrlImpl = (p) => p;
}

export interface ProfileResourcePaths {
  extensions: readonly string[];
  skills: readonly string[];
  prompts: readonly string[];
  themes: readonly string[];
}

export function setProfilePiResourcePaths(paths: ProfileResourcePaths): void {
  if (!state) throw new Error("profile/resource-paths: not installed");
  state.profilePiResourcePaths.extensions.splice(0, state.profilePiResourcePaths.extensions.length, ...paths.extensions);
  state.profilePiResourcePaths.skills.splice(0, state.profilePiResourcePaths.skills.length, ...paths.skills);
  state.profilePiResourcePaths.prompts.splice(0, state.profilePiResourcePaths.prompts.length, ...paths.prompts);
  state.profilePiResourcePaths.themes.splice(0, state.profilePiResourcePaths.themes.length, ...paths.themes);
  syncPiNativeResourcePaths();
}

export async function refreshMarketplacePiResourcePaths(): Promise<void> {
  if (!state) throw new Error("profile/resource-paths: not installed");
  const resources = await piResources.listPiPluginResourcePaths(state.cwd);
  const agentFiles = await piResources.listPiPluginAgentFiles(state.cwd);
  const next = {
    extensions: resources.flatMap((entry) => entry.extensions),
    skills: resources.flatMap((entry) => entry.skills),
    prompts: resources.flatMap((entry) => entry.prompts),
    themes: resources.flatMap((entry) => entry.themes),
  };
  state.piMarketplaceResourcePaths.extensions.splice(0, state.piMarketplaceResourcePaths.extensions.length, ...new Set(next.extensions));
  state.piMarketplaceResourcePaths.skills.splice(0, state.piMarketplaceResourcePaths.skills.length, ...new Set(next.skills));
  state.piMarketplaceResourcePaths.prompts.splice(0, state.piMarketplaceResourcePaths.prompts.length, ...new Set(next.prompts));
  state.piMarketplaceResourcePaths.themes.splice(0, state.piMarketplaceResourcePaths.themes.length, ...new Set(next.themes));
  state.piMarketplaceAgentFiles.splice(0, state.piMarketplaceAgentFiles.length, ...agentFiles.map(({ path, content }) => ({ path, content })));
  syncPiNativeResourcePaths();
  await refreshPiHookConfigs();
}

export async function refreshPiHookConfigs(): Promise<void> {
  if (!state) throw new Error("profile/resource-paths: not installed");
  const resources = await piResources.listPiPluginResourcePaths(state.cwd);
  const configs = await discoverHookConfigs([
    ...state.profilePiPackagePaths,
    ...resources.map((entry) => entry.plugin.root),
  ]);
  state.hookConfigs.splice(0, state.hookConfigs.length, ...configs);
}

function syncPiNativeResourcePaths(): void {
  if (!state) return;
  const merge = (profilePaths: readonly string[], marketplacePaths: readonly string[]) => [...new Set([...profilePaths, ...marketplacePaths])];
  const profilePackageRoots = state.profilePiPackagePaths;
  const omitAutoDiscovered = (resourcePaths: readonly string[]) => resourcePaths.filter((path) =>
    !profilePackageRoots.some((packageRoot) => isPathWithinImpl(packageRoot, path)));
  state.piNativeResourcePaths.skills.splice(0, state.piNativeResourcePaths.skills.length, ...merge(state.profilePiResourcePaths.skills, state.piMarketplaceResourcePaths.skills));
  state.piNativeResourcePaths.prompts.splice(0, state.piNativeResourcePaths.prompts.length, ...merge(omitAutoDiscovered(state.profilePiResourcePaths.prompts), state.piMarketplaceResourcePaths.prompts));
  state.piNativeResourcePaths.themes.splice(0, state.piNativeResourcePaths.themes.length, ...merge(omitAutoDiscovered(state.profilePiResourcePaths.themes), state.piMarketplaceResourcePaths.themes));
}

export function nativePiResourcePaths(): {
  additionalSkillPaths: string[];
  additionalPromptTemplatePaths: string[];
  additionalThemePaths: string[];
} {
  if (!state) throw new Error("profile/resource-paths: not installed");
  return {
    additionalSkillPaths: state.piNativeResourcePaths.skills,
    additionalPromptTemplatePaths: state.piNativeResourcePaths.prompts,
    additionalThemePaths: state.piNativeResourcePaths.themes,
  };
}

export function profileArtifactModuleUrl(path: string): string {
  if (!state) throw new Error("profile/resource-paths: not installed");
  const url = new URL(toModuleUrlImpl(path));
  url.searchParams.set("app_profile_reload", String(state.profileArtifactGeneration));
  return url.href;
}

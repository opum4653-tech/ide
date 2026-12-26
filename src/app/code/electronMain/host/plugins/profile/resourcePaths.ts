/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as ninsorAgentResources from "../../ninsorAgent/ninsorAgentResources";
import { discoverHookConfigs } from "../../core/agentHooks";
import { type AgentHostState } from "../../../../../platform/agent/node/host/core/stateShape";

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

export function setProfileNinsorResourcePaths(paths: ProfileResourcePaths): void {
  if (!state) throw new Error("profile/resource-paths: not installed");
  state.profileNinsorResourcePaths.extensions.splice(0, state.profileNinsorResourcePaths.extensions.length, ...paths.extensions);
  state.profileNinsorResourcePaths.skills.splice(0, state.profileNinsorResourcePaths.skills.length, ...paths.skills);
  state.profileNinsorResourcePaths.prompts.splice(0, state.profileNinsorResourcePaths.prompts.length, ...paths.prompts);
  state.profileNinsorResourcePaths.themes.splice(0, state.profileNinsorResourcePaths.themes.length, ...paths.themes);
  syncNinsorNativeResourcePaths();
}

export async function refreshMarketplaceNinsorResourcePaths(): Promise<void> {
  if (!state) throw new Error("profile/resource-paths: not installed");
  const resources = await ninsorAgentResources.listNinsorPluginResourcePaths(state.cwd);
  const agentFiles = await ninsorAgentResources.listNinsorPluginAgentFiles(state.cwd);
  const next = {
    extensions: resources.flatMap((entry) => entry.extensions),
    skills: resources.flatMap((entry) => entry.skills),
    prompts: resources.flatMap((entry) => entry.prompts),
    themes: resources.flatMap((entry) => entry.themes),
  };
  state.ninsorAgentMarketplaceResourcePaths.extensions.splice(0, state.ninsorAgentMarketplaceResourcePaths.extensions.length, ...new Set(next.extensions));
  state.ninsorAgentMarketplaceResourcePaths.skills.splice(0, state.ninsorAgentMarketplaceResourcePaths.skills.length, ...new Set(next.skills));
  state.ninsorAgentMarketplaceResourcePaths.prompts.splice(0, state.ninsorAgentMarketplaceResourcePaths.prompts.length, ...new Set(next.prompts));
  state.ninsorAgentMarketplaceResourcePaths.themes.splice(0, state.ninsorAgentMarketplaceResourcePaths.themes.length, ...new Set(next.themes));
  state.ninsorAgentMarketplaceAgentFiles.splice(0, state.ninsorAgentMarketplaceAgentFiles.length, ...agentFiles.map(({ path, content }) => ({ path, content })));
  syncNinsorNativeResourcePaths();
  await refreshNinsorHookConfigs();
}

export async function refreshNinsorHookConfigs(): Promise<void> {
  if (!state) throw new Error("profile/resource-paths: not installed");
  const resources = await ninsorAgentResources.listNinsorPluginResourcePaths(state.cwd);
  const configs = await discoverHookConfigs([
    ...state.profileNinsorPackagePaths,
    ...resources.map((entry) => entry.plugin.root),
  ]);
  state.hookConfigs.splice(0, state.hookConfigs.length, ...configs);
}

function syncNinsorNativeResourcePaths(): void {
  if (!state) return;
  const merge = (profilePaths: readonly string[], marketplacePaths: readonly string[]) => [...new Set([...profilePaths, ...marketplacePaths])];
  const profilePackageRoots = state.profileNinsorPackagePaths;
  const omitAutoDiscovered = (resourcePaths: readonly string[]) => resourcePaths.filter((path) =>
    !profilePackageRoots.some((packageRoot) => isPathWithinImpl(packageRoot, path)));
  state.ninsorAgentNativeResourcePaths.skills.splice(0, state.ninsorAgentNativeResourcePaths.skills.length, ...merge(state.profileNinsorResourcePaths.skills, state.ninsorAgentMarketplaceResourcePaths.skills));
  state.ninsorAgentNativeResourcePaths.prompts.splice(0, state.ninsorAgentNativeResourcePaths.prompts.length, ...merge(omitAutoDiscovered(state.profileNinsorResourcePaths.prompts), state.ninsorAgentMarketplaceResourcePaths.prompts));
  state.ninsorAgentNativeResourcePaths.themes.splice(0, state.ninsorAgentNativeResourcePaths.themes.length, ...merge(omitAutoDiscovered(state.profileNinsorResourcePaths.themes), state.ninsorAgentMarketplaceResourcePaths.themes));
}

export function nativeNinsorResourcePaths(): {
  additionalSkillPaths: string[];
  additionalPromptTemplatePaths: string[];
  additionalThemePaths: string[];
} {
  if (!state) throw new Error("profile/resource-paths: not installed");
  return {
    additionalSkillPaths: state.ninsorAgentNativeResourcePaths.skills,
    additionalPromptTemplatePaths: state.ninsorAgentNativeResourcePaths.prompts,
    additionalThemePaths: state.ninsorAgentNativeResourcePaths.themes,
  };
}

export function profileArtifactModuleUrl(path: string): string {
  if (!state) throw new Error("profile/resource-paths: not installed");
  const url = new URL(toModuleUrlImpl(path));
  url.searchParams.set("app_profile_reload", String(state.profileArtifactGeneration));
  return url.href;
}

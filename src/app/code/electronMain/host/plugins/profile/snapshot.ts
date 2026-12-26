/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import type { AppNinsorExtensionSpec, PluginProfile } from "@app/pluginHost";
import type { HookRuntimeConfig } from "../../core/agentHooks";
import type { NinsorAgentExtensionStatus } from "../../ninsorAgent/ninsorAgentExtensions";

import { type AgentHostState } from "../../../../../platform/agent/node/host/core/stateShape";

let state: AgentHostState | null = null;
let setProfileNinsorResourcePaths: (paths: {
  extensions: string[];
  skills: string[];
  prompts: string[];
  themes: string[];
}) => void = () => undefined;

export function installProfileSnapshot(deps: {
  state: AgentHostState;
  setProfileNinsorResourcePaths: (paths: {
    extensions: string[];
    skills: string[];
    prompts: string[];
    themes: string[];
  }) => void;
}): void {
  if (deps.state) state = deps.state;
  if (deps.setProfileNinsorResourcePaths) setProfileNinsorResourcePaths = deps.setProfileNinsorResourcePaths;
}

export type NinsorAgentProfileSnapshot = {
  profilePackageJson: string | undefined;
  profilePackagePaths: string[];
  profileBundle: PluginProfile | null;
  activePluginProfile: PluginProfile | null;
  profileNinsorExtensions: readonly AppNinsorExtensionSpec[];
  profileNinsorPackagePaths: string[];
  profileNinsorResourcePaths: {
    extensions: string[];
    skills: string[];
    prompts: string[];
    themes: string[];
  };
  ninsorAgentNativeResourcePaths: {
    skills: string[];
    prompts: string[];
    themes: string[];
  };
  ninsorAgentMarketplaceResourcePaths: {
    extensions: string[];
    skills: string[];
    prompts: string[];
    themes: string[];
  };
  ninsorAgentMarketplaceAgentFiles: Array<{ path: string; content: string }>;
  ninsorAgentExtensionPaths: string[];
  ninsorAgentExtensionFactories: Array<{ name: string; factory: ExtensionFactory; hidden: true }>;
  hookConfigs: HookRuntimeConfig[];
  ninsorAgentExtensionStatuses: NinsorAgentExtensionStatus[];
};

export function captureNinsorProfileSnapshot(): NinsorAgentProfileSnapshot {
  if (!state) {
    return {
      profilePackageJson: undefined,
      profilePackagePaths: [],
      profileBundle: null,
      activePluginProfile: null,
      profileNinsorExtensions: [],
      profileNinsorPackagePaths: [],
      profileNinsorResourcePaths: { extensions: [], skills: [], prompts: [], themes: [] },
      ninsorAgentNativeResourcePaths: { skills: [], prompts: [], themes: [] },
      ninsorAgentMarketplaceResourcePaths: { extensions: [], skills: [], prompts: [], themes: [] },
      ninsorAgentMarketplaceAgentFiles: [],
      ninsorAgentExtensionPaths: [],
      ninsorAgentExtensionFactories: [],
      hookConfigs: [],
      ninsorAgentExtensionStatuses: [],
    };
  }
  return {
    profilePackageJson: state.profilePackageJson,
    profilePackagePaths: [...state.profilePackagePaths],
    profileBundle: state.profileBundle,
    activePluginProfile: state.activePluginProfile,
    profileNinsorExtensions: [...state.profileNinsorExtensions],
    profileNinsorPackagePaths: [...state.profileNinsorPackagePaths],
    profileNinsorResourcePaths: {
      extensions: [...state.profileNinsorResourcePaths.extensions],
      skills: [...state.profileNinsorResourcePaths.skills],
      prompts: [...state.profileNinsorResourcePaths.prompts],
      themes: [...state.profileNinsorResourcePaths.themes],
    },
    ninsorAgentNativeResourcePaths: {
      skills: [...state.ninsorAgentNativeResourcePaths.skills],
      prompts: [...state.ninsorAgentNativeResourcePaths.prompts],
      themes: [...state.ninsorAgentNativeResourcePaths.themes],
    },
    ninsorAgentMarketplaceResourcePaths: {
      extensions: [...state.ninsorAgentMarketplaceResourcePaths.extensions],
      skills: [...state.ninsorAgentMarketplaceResourcePaths.skills],
      prompts: [...state.ninsorAgentMarketplaceResourcePaths.prompts],
      themes: [...state.ninsorAgentMarketplaceResourcePaths.themes],
    },
    ninsorAgentMarketplaceAgentFiles: state.ninsorAgentMarketplaceAgentFiles.map((file) => ({ ...file })),
    ninsorAgentExtensionPaths: [...state.ninsorAgentExtensionPaths],
    ninsorAgentExtensionFactories: [...state.ninsorAgentExtensionFactories],
    hookConfigs: [...state.hookConfigs],
    ninsorAgentExtensionStatuses: state.ninsorAgentExtensionStatuses.map((status) => ({ ...status })),
  };
}

export function restoreNinsorProfileSnapshot(snapshot: NinsorAgentProfileSnapshot): void {
  if (!state) return;
  state.profilePackageJson = snapshot.profilePackageJson;
  state.profilePackagePaths.splice(
    0,
    state.profilePackagePaths.length,
    ...snapshot.profilePackagePaths,
  );
  state.profileBundle = snapshot.profileBundle;
  state.activePluginProfile = snapshot.activePluginProfile;
  state.profileNinsorExtensions = [...snapshot.profileNinsorExtensions];
  state.profileNinsorPackagePaths.splice(
    0,
    state.profileNinsorPackagePaths.length,
    ...snapshot.profileNinsorPackagePaths,
  );
  setProfileNinsorResourcePaths(snapshot.profileNinsorResourcePaths);
  state.ninsorAgentNativeResourcePaths.skills.splice(
    0,
    state.ninsorAgentNativeResourcePaths.skills.length,
    ...snapshot.ninsorAgentNativeResourcePaths.skills,
  );
  state.ninsorAgentNativeResourcePaths.prompts.splice(
    0,
    state.ninsorAgentNativeResourcePaths.prompts.length,
    ...snapshot.ninsorAgentNativeResourcePaths.prompts,
  );
  state.ninsorAgentNativeResourcePaths.themes.splice(
    0,
    state.ninsorAgentNativeResourcePaths.themes.length,
    ...snapshot.ninsorAgentNativeResourcePaths.themes,
  );
  state.ninsorAgentMarketplaceResourcePaths.extensions.splice(
    0,
    state.ninsorAgentMarketplaceResourcePaths.extensions.length,
    ...snapshot.ninsorAgentMarketplaceResourcePaths.extensions,
  );
  state.ninsorAgentMarketplaceResourcePaths.skills.splice(
    0,
    state.ninsorAgentMarketplaceResourcePaths.skills.length,
    ...snapshot.ninsorAgentMarketplaceResourcePaths.skills,
  );
  state.ninsorAgentMarketplaceResourcePaths.prompts.splice(
    0,
    state.ninsorAgentMarketplaceResourcePaths.prompts.length,
    ...snapshot.ninsorAgentMarketplaceResourcePaths.prompts,
  );
  state.ninsorAgentMarketplaceResourcePaths.themes.splice(
    0,
    state.ninsorAgentMarketplaceResourcePaths.themes.length,
    ...snapshot.ninsorAgentMarketplaceResourcePaths.themes,
  );
  state.ninsorAgentMarketplaceAgentFiles.splice(
    0,
    state.ninsorAgentMarketplaceAgentFiles.length,
    ...snapshot.ninsorAgentMarketplaceAgentFiles.map((file) => ({ ...file })),
  );
  state.ninsorAgentExtensionPaths.splice(0, state.ninsorAgentExtensionPaths.length, ...snapshot.ninsorAgentExtensionPaths);
  state.ninsorAgentExtensionFactories.splice(
    0,
    state.ninsorAgentExtensionFactories.length,
    ...snapshot.ninsorAgentExtensionFactories,
  );
  state.hookConfigs.splice(0, state.hookConfigs.length, ...snapshot.hookConfigs);
  state.ninsorAgentExtensionStatuses = snapshot.ninsorAgentExtensionStatuses.map((status) => ({ ...status }));
}

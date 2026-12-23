/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import type { AppPiExtensionSpec, PluginProfile } from "@app/plugin-host";
import type { HookRuntimeConfig } from "../../core/agentHooks";
import type { PiExtensionStatus } from "../../pi/piExtensions";

import { type AgentHostState } from "../../../../../../../packages/agents/main/src/core/stateShape";

let state: AgentHostState | null = null;
let setProfilePiResourcePaths: (paths: {
  extensions: string[];
  skills: string[];
  prompts: string[];
  themes: string[];
}) => void = () => undefined;

export function installProfileSnapshot(deps: {
  state: AgentHostState;
  setProfilePiResourcePaths: (paths: {
    extensions: string[];
    skills: string[];
    prompts: string[];
    themes: string[];
  }) => void;
}): void {
  if (deps.state) state = deps.state;
  if (deps.setProfilePiResourcePaths) setProfilePiResourcePaths = deps.setProfilePiResourcePaths;
}

export type PiProfileSnapshot = {
  profilePackageJson: string | undefined;
  profilePackagePaths: string[];
  profileBundle: PluginProfile | null;
  activePluginProfile: PluginProfile | null;
  profilePiExtensions: readonly AppPiExtensionSpec[];
  profilePiPackagePaths: string[];
  profilePiResourcePaths: {
    extensions: string[];
    skills: string[];
    prompts: string[];
    themes: string[];
  };
  piNativeResourcePaths: {
    skills: string[];
    prompts: string[];
    themes: string[];
  };
  piMarketplaceResourcePaths: {
    extensions: string[];
    skills: string[];
    prompts: string[];
    themes: string[];
  };
  piMarketplaceAgentFiles: Array<{ path: string; content: string }>;
  piExtensionPaths: string[];
  piExtensionFactories: Array<{ name: string; factory: ExtensionFactory; hidden: true }>;
  hookConfigs: HookRuntimeConfig[];
  piExtensionStatuses: PiExtensionStatus[];
};

export function capturePiProfileSnapshot(): PiProfileSnapshot {
  if (!state) {
    return {
      profilePackageJson: undefined,
      profilePackagePaths: [],
      profileBundle: null,
      activePluginProfile: null,
      profilePiExtensions: [],
      profilePiPackagePaths: [],
      profilePiResourcePaths: { extensions: [], skills: [], prompts: [], themes: [] },
      piNativeResourcePaths: { skills: [], prompts: [], themes: [] },
      piMarketplaceResourcePaths: { extensions: [], skills: [], prompts: [], themes: [] },
      piMarketplaceAgentFiles: [],
      piExtensionPaths: [],
      piExtensionFactories: [],
      hookConfigs: [],
      piExtensionStatuses: [],
    };
  }
  return {
    profilePackageJson: state.profilePackageJson,
    profilePackagePaths: [...state.profilePackagePaths],
    profileBundle: state.profileBundle,
    activePluginProfile: state.activePluginProfile,
    profilePiExtensions: [...state.profilePiExtensions],
    profilePiPackagePaths: [...state.profilePiPackagePaths],
    profilePiResourcePaths: {
      extensions: [...state.profilePiResourcePaths.extensions],
      skills: [...state.profilePiResourcePaths.skills],
      prompts: [...state.profilePiResourcePaths.prompts],
      themes: [...state.profilePiResourcePaths.themes],
    },
    piNativeResourcePaths: {
      skills: [...state.piNativeResourcePaths.skills],
      prompts: [...state.piNativeResourcePaths.prompts],
      themes: [...state.piNativeResourcePaths.themes],
    },
    piMarketplaceResourcePaths: {
      extensions: [...state.piMarketplaceResourcePaths.extensions],
      skills: [...state.piMarketplaceResourcePaths.skills],
      prompts: [...state.piMarketplaceResourcePaths.prompts],
      themes: [...state.piMarketplaceResourcePaths.themes],
    },
    piMarketplaceAgentFiles: state.piMarketplaceAgentFiles.map((file) => ({ ...file })),
    piExtensionPaths: [...state.piExtensionPaths],
    piExtensionFactories: [...state.piExtensionFactories],
    hookConfigs: [...state.hookConfigs],
    piExtensionStatuses: state.piExtensionStatuses.map((status) => ({ ...status })),
  };
}

export function restorePiProfileSnapshot(snapshot: PiProfileSnapshot): void {
  if (!state) return;
  state.profilePackageJson = snapshot.profilePackageJson;
  state.profilePackagePaths.splice(
    0,
    state.profilePackagePaths.length,
    ...snapshot.profilePackagePaths,
  );
  state.profileBundle = snapshot.profileBundle;
  state.activePluginProfile = snapshot.activePluginProfile;
  state.profilePiExtensions = [...snapshot.profilePiExtensions];
  state.profilePiPackagePaths.splice(
    0,
    state.profilePiPackagePaths.length,
    ...snapshot.profilePiPackagePaths,
  );
  setProfilePiResourcePaths(snapshot.profilePiResourcePaths);
  state.piNativeResourcePaths.skills.splice(
    0,
    state.piNativeResourcePaths.skills.length,
    ...snapshot.piNativeResourcePaths.skills,
  );
  state.piNativeResourcePaths.prompts.splice(
    0,
    state.piNativeResourcePaths.prompts.length,
    ...snapshot.piNativeResourcePaths.prompts,
  );
  state.piNativeResourcePaths.themes.splice(
    0,
    state.piNativeResourcePaths.themes.length,
    ...snapshot.piNativeResourcePaths.themes,
  );
  state.piMarketplaceResourcePaths.extensions.splice(
    0,
    state.piMarketplaceResourcePaths.extensions.length,
    ...snapshot.piMarketplaceResourcePaths.extensions,
  );
  state.piMarketplaceResourcePaths.skills.splice(
    0,
    state.piMarketplaceResourcePaths.skills.length,
    ...snapshot.piMarketplaceResourcePaths.skills,
  );
  state.piMarketplaceResourcePaths.prompts.splice(
    0,
    state.piMarketplaceResourcePaths.prompts.length,
    ...snapshot.piMarketplaceResourcePaths.prompts,
  );
  state.piMarketplaceResourcePaths.themes.splice(
    0,
    state.piMarketplaceResourcePaths.themes.length,
    ...snapshot.piMarketplaceResourcePaths.themes,
  );
  state.piMarketplaceAgentFiles.splice(
    0,
    state.piMarketplaceAgentFiles.length,
    ...snapshot.piMarketplaceAgentFiles.map((file) => ({ ...file })),
  );
  state.piExtensionPaths.splice(0, state.piExtensionPaths.length, ...snapshot.piExtensionPaths);
  state.piExtensionFactories.splice(
    0,
    state.piExtensionFactories.length,
    ...snapshot.piExtensionFactories,
  );
  state.hookConfigs.splice(0, state.hookConfigs.length, ...snapshot.hookConfigs);
  state.piExtensionStatuses = snapshot.piExtensionStatuses.map((status) => ({ ...status }));
}

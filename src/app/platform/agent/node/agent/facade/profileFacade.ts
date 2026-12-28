/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentHostState } from "../stateShape";
import { ninsorAgentHome } from "../agentPaths";
import {
  setProfileNinsorResourcePaths as setProfileNinsorResourcePathsImpl,
  refreshMarketplaceNinsorResourcePaths as refreshMarketplaceNinsorResourcePathsImpl,
  profileArtifactModuleUrl as profileArtifactModuleUrlImpl,
  nativeNinsorResourcePaths as nativeNinsorResourcePathsImpl,
} from "../../extensions/profile/resourcePaths";
import { refreshNinsorExtensions as refreshNinsorExtensionsImpl } from "../../extensions/extensionRefresh";
import {
  marketplaceArtifactPackagePaths as marketplaceArtifactPackagePathsImpl,
  artifactPackagePaths as artifactPackagePathsImpl,
  profilePatchPaths as profilePatchPathsImpl,
  profileResourceWatchPaths as profileResourceWatchPathsImpl,
} from "../../extensions/profile/paths";
import {
  startProfileWatchers as startProfileWatchersImpl,
  stopProfileWatchers as stopProfileWatchersImpl,
} from "../../extensions/profile/watchers";
import { scheduleProfileReload } from "../../extensions/profileReloadTransaction";
import { listProfileRemoteContributions as listProfileRemoteContributionsImpl } from "../../extensions/surface/profileRemoteContributions";
import { installDefaultNinsorPackages as installDefaultNinsorPackagesImpl } from "../../extensions/defaultPackageInstaller";
import { profilePackages as profilePackagesImpl } from "../../extensions/profile/unifiedPackages";
import {
  listAllNinsorSessions as listAllNinsorSessionsImpl,
  persistedSessionPath as persistedSessionPathImpl,
} from "../../extensions/sessionFactories";

export function buildProfileFacade(state: AgentHostState) {
  const profileResourceWatchPathsFn = (): string[] =>
    profileResourceWatchPathsImpl(state.profileOptions, state.profilePackagePaths, ninsorAgentHome);
  return {
    setProfileNinsorResourcePaths: (paths: {
      extensions: readonly string[];
      skills: readonly string[];
      prompts: readonly string[];
      themes: readonly string[];
    }) => setProfileNinsorResourcePathsImpl(paths),
    refreshMarketplaceNinsorResourcePaths: () => refreshMarketplaceNinsorResourcePathsImpl(),
    profileArtifactModuleUrl: (path: string) => profileArtifactModuleUrlImpl(path),
    refreshNinsorExtensions: () => refreshNinsorExtensionsImpl(),
    profilePatchPaths: () => profilePatchPathsImpl(state.profileOptions, ninsorAgentHome),
    profileResourceWatchPaths: () => profileResourceWatchPathsFn(),
    marketplaceArtifactPackagePaths: () => marketplaceArtifactPackagePathsImpl(state.cwd ?? null),
    artifactPackagePaths: () => artifactPackagePathsImpl(state.profilePackagePaths, state.cwd ?? null),
    stopProfileWatchers: () => stopProfileWatchersImpl(state),
    nativeNinsorResourcePaths: () => nativeNinsorResourcePathsImpl(),
    listAllNinsorSessions: () => listAllNinsorSessionsImpl(),
    persistedSessionPath: (sessionId: string | undefined) => persistedSessionPathImpl(sessionId),
    startProfileWatchers: () =>
      startProfileWatchersImpl(state, scheduleProfileReload, profileResourceWatchPathsFn),
    listProfileRemoteContributions: () => listProfileRemoteContributionsImpl(state),
    profilePackages: () => profilePackagesImpl(),
    installDefaultNinsorPackages: (options?: { force?: boolean }) => installDefaultNinsorPackagesImpl(options),
  };
}

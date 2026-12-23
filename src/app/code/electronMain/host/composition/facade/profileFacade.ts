/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentHostState } from "../../../../../../../packages/agents/main/src/core/stateShape";
import { piHome } from "../../../../../../../packages/agents/main/src/core/hostPaths";
import {
  setProfilePiResourcePaths as setProfilePiResourcePathsImpl,
  refreshMarketplacePiResourcePaths as refreshMarketplacePiResourcePathsImpl,
  profileArtifactModuleUrl as profileArtifactModuleUrlImpl,
  nativePiResourcePaths as nativePiResourcePathsImpl,
} from "../../plugins/profile/resourcePaths";
import { refreshPiExtensions as refreshPiExtensionsImpl } from "../../plugins/piRuntimeRefresh";
import {
  marketplaceArtifactPackagePaths as marketplaceArtifactPackagePathsImpl,
  artifactPackagePaths as artifactPackagePathsImpl,
  profilePatchPaths as profilePatchPathsImpl,
  profileResourceWatchPaths as profileResourceWatchPathsImpl,
} from "../../plugins/profile/paths";
import {
  startProfileWatchers as startProfileWatchersImpl,
  stopProfileWatchers as stopProfileWatchersImpl,
} from "../../plugins/profile/watchers";
import { scheduleProfileReload } from "../../plugins/profileReloadTransaction";
import { listProfileRemoteContributions as listProfileRemoteContributionsImpl } from "../../plugins/surface/profileRemoteContributions";
import { installDefaultPiPackages as installDefaultPiPackagesImpl } from "../../plugins/defaultPiPackageInstaller";
import { profilePackages as profilePackagesImpl } from "../../plugins/profile/unifiedPackages";
import {
  listAllPiSessions as listAllPiSessionsImpl,
  persistedSessionPath as persistedSessionPathImpl,
} from "../../plugins/piRuntimeFactories";

export function buildProfileFacade(state: AgentHostState) {
  const profileResourceWatchPathsFn = (): string[] =>
    profileResourceWatchPathsImpl(state.profileOptions, state.profilePackagePaths, piHome);
  return {
    setProfilePiResourcePaths: (paths: {
      extensions: readonly string[];
      skills: readonly string[];
      prompts: readonly string[];
      themes: readonly string[];
    }) => setProfilePiResourcePathsImpl(paths),
    refreshMarketplacePiResourcePaths: () => refreshMarketplacePiResourcePathsImpl(),
    profileArtifactModuleUrl: (path: string) => profileArtifactModuleUrlImpl(path),
    refreshPiExtensions: () => refreshPiExtensionsImpl(),
    profilePatchPaths: () => profilePatchPathsImpl(state.profileOptions, piHome),
    profileResourceWatchPaths: () => profileResourceWatchPathsFn(),
    marketplaceArtifactPackagePaths: () => marketplaceArtifactPackagePathsImpl(state.cwd ?? null),
    artifactPackagePaths: () => artifactPackagePathsImpl(state.profilePackagePaths, state.cwd ?? null),
    stopProfileWatchers: () => stopProfileWatchersImpl(state),
    nativePiResourcePaths: () => nativePiResourcePathsImpl(),
    listAllPiSessions: () => listAllPiSessionsImpl(),
    persistedSessionPath: (sessionId: string | undefined) => persistedSessionPathImpl(sessionId),
    startProfileWatchers: () =>
      startProfileWatchersImpl(state, scheduleProfileReload, profileResourceWatchPathsFn),
    listProfileRemoteContributions: () => listProfileRemoteContributionsImpl(state),
    profilePackages: () => profilePackagesImpl(),
    installDefaultPiPackages: (options?: { force?: boolean }) => installDefaultPiPackagesImpl(options),
  };
}

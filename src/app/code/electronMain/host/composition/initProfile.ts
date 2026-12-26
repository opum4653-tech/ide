/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { fileURLToPath } from "node:url";
import { join } from "node:path";

import {
  ensureDefaultNinsorPackages,
  materializeAppProfile,
  type PluginProfile,
} from "@app/pluginHost";

import { runtimeProfileBundle } from "../plugins/profile/bundles";

import { type AgentHostState } from "../../../../platform/agent/node/host/core/stateShape";
import type { AppProfileOptions } from "@app/pluginHost";
import type { ResolvedProfileOptions } from "./profileOptions";

export interface InitProfileDeps {
  state: AgentHostState;
  resolvedProfile: ResolvedProfileOptions;
  profileOptions: AppProfileOptions | null;
  ninsorAgentHome: () => string;
  emitPluginEvent: (type: string, payload: unknown) => void;
  setProfileNinsorResourcePaths: (paths: {
    extensions: readonly string[];
    skills: readonly string[];
    prompts: readonly string[];
    themes: readonly string[];
  }) => void;
  startProfileWatchers: () => Promise<void>;
}

export async function initProfile(deps: InitProfileDeps): Promise<{
  profileBundle?: PluginProfile;
  profilePackageJson?: string;
}> {
  const {
    state,
    resolvedProfile,
    profileOptions,
    ninsorAgentHome,
    emitPluginEvent,
    setProfileNinsorResourcePaths,
    startProfileWatchers,
  } = deps;

  if (process.env.APP_INSTALL_DEFAULT_PI === "1" && profileOptions?.profileDir) {
    void ensureDefaultNinsorPackages({ profileDir: profileOptions.profileDir }).then((results) => {
      const failed = results.filter((r) => r.status === "failed");
      const installed = results.filter((r) => r.status === "installed");
      if (installed.length || failed.length) {
        console.log(
          `[app] default Pi bundle: installed=${installed.length} skipped=${results.filter((r) => r.status === "skipped").length} failed=${failed.length}`,
          failed.map((r) => `${r.spec}: ${r.error}`),
        );
      }
    }).catch((error) => {
      console.warn("[app] default Pi bundle install failed:", error);
    });
  }

  state.profileOptions = profileOptions
    ? {
        ...profileOptions,
        anchors: [fileURLToPath(import.meta.url), join(resolvedProfile.profileDir, "package.json")],
        scope: {
          dshHomePath: (sub: string) => join(ninsorAgentHome(), sub),
          process: { platform: process.platform, env: process.env },
        },
      }
    : null;

  if (!profileOptions) {
    return {};
  }

  try {
    const materialized = await materializeAppProfile(state.profileOptions!);
    const runtimeBundle = await runtimeProfileBundle(materialized.bundle);
    state.profilePackageJson = materialized.profile.packageJson;
    state.profilePackagePaths.splice(
      0,
      state.profilePackagePaths.length,
      ...materialized.profile.packagePaths,
    );
    const profileBundle: PluginProfile = {
      entries: [...runtimeBundle.entries],
      patches: runtimeBundle.patches,
    };
    state.profileBundle = profileBundle;
    state.profileNinsorExtensions = materialized.profile.ninsorAgentExtensions;
    state.profileNinsorPackagePaths.splice(
      0,
      state.profileNinsorPackagePaths.length,
      ...materialized.profile.ninsorAgentPackagePaths,
    );
    setProfileNinsorResourcePaths(materialized.profile.ninsorAgentResourcePaths);
    await startProfileWatchers();
    emitPluginEvent("profile/loaded", {
      name: materialized.profile.name,
      bundles: materialized.profile.bundles,
      ninsorAgentExtensions: materialized.profile.ninsorAgentExtensions.map((extension) => extension.id),
    });
    return { profileBundle, profilePackageJson: materialized.profile.packageJson };
  } catch (error) {
    emitPluginEvent("profile/failed", {
      name: resolvedProfile.profileName,
      error: String(error),
      profileDir: resolvedProfile.profileDir,
    });
    throw error;
  }
}

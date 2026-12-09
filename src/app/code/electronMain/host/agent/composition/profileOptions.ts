/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join, resolve } from "node:path";

import { defaultAppProfileHome, type AppProfileOptions } from "@app/plugin-host";

export interface ResolvedProfileOptions {
   
  profileName: string;
   
  profileDir: string;
   
  profileDirRaw: string | undefined;
   
  home: string;
}

/**
 * Resolve profile options from environment variables + plugin-host defaults.
 *
 * Env precedence:
 *   - APP_PROFILE  → profileName  (preferred)
 *   - PI_PROFILE         → profileName  (legacy alias)
 *   - APP_PROFILE_DIR → profileDir (overrides home-relative resolution)
 *
 * @param env  process.env-like object (defaults to process.env for convenience)
 */
export function resolveProfileOptions(
  env: NodeJS.ProcessEnv = process.env,
): ResolvedProfileOptions {
  const profileName = env.APP_PROFILE ?? env.PI_PROFILE;
  const profileDirRaw = env.APP_PROFILE_DIR;
  const profileHome = defaultAppProfileHome();
  const selectedProfileName = profileName ?? "desktop";
  const selectedProfileDir = profileDirRaw
    ? resolve(profileDirRaw)
    : join(profileHome, "profiles", selectedProfileName);

  return {
    profileName: selectedProfileName,
    profileDir: selectedProfileDir,
    profileDirRaw,
    home: profileHome,
  };
}

export function bootstrapProfileOptions(
  env: NodeJS.ProcessEnv = process.env,
): AppProfileOptions {
  const resolved = resolveProfileOptions(env);
  return {
    profileName: resolved.profileName,
    profileDir: resolved.profileDirRaw,
    home: resolved.home,
  };
}

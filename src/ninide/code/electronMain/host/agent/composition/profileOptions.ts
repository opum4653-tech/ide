/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join, resolve } from "node:path";

import { defaultNinIDEProfileHome, type NinIDEProfileOptions } from "@ninide/plugin-host";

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
 *   - NINIDE_PROFILE  → profileName  (preferred)
 *   - PI_PROFILE         → profileName  (legacy alias)
 *   - NINIDE_PROFILE_DIR → profileDir (overrides home-relative resolution)
 *
 * @param env  process.env-like object (defaults to process.env for convenience)
 */
export function resolveProfileOptions(
  env: NodeJS.ProcessEnv = process.env,
): ResolvedProfileOptions {
  const profileName = env.NINIDE_PROFILE ?? env.PI_PROFILE;
  const profileDirRaw = env.NINIDE_PROFILE_DIR;
  const profileHome = defaultNinIDEProfileHome();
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
): NinIDEProfileOptions {
  const resolved = resolveProfileOptions(env);
  return {
    profileName: resolved.profileName,
    profileDir: resolved.profileDirRaw,
    home: resolved.home,
  };
}

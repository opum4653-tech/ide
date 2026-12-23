/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  bootstrapProfileOptions as bootstrapProfileOptionsImpl,
  resolveProfileOptions as resolveProfileOptionsImpl,
} from "./profileOptions";
import {
  ensureAppProfile as ensureAppProfileImpl,
  type AppProfileOptions,
} from "@app/plugin-host";
import { type ResolvedProfileOptions } from "./profileOptions";

export interface ProfileOptionsSetupDeps {
  env?: NodeJS.ProcessEnv;
}

export interface ProfileOptionsSetupResult {
  resolvedProfile: ResolvedProfileOptions;
  profileOptions: AppProfileOptions | null;
}

export async function setupProfileOptions(deps: ProfileOptionsSetupDeps = {}): Promise<ProfileOptionsSetupResult> {
  const env = deps.env ?? process.env;
  const resolvedProfile = resolveProfileOptionsImpl(env);
  const profileOptions = bootstrapProfileOptionsImpl(env);
  await ensureAppProfileImpl(profileOptions);
  return { resolvedProfile, profileOptions };
}

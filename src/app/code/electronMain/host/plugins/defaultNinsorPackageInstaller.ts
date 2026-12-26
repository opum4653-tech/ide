/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ensureDefaultNinsorPackages, type DefaultNinsorPackageResult } from "@app/pluginHost";
import { type AgentHostState } from "../../../../platform/agent/node/host/core/stateShape";

let state: AgentHostState | null = null;

export interface InstallDefaultNinsorPackageInstallerDeps {
  state: AgentHostState;
}

export function installDefaultNinsorPackageInstaller(deps: InstallDefaultNinsorPackageInstallerDeps): void {
  if (deps.state) state = deps.state;
}

export function __resetDefaultNinsorPackageInstallerForTest(): void {
  state = null;
}

export async function installDefaultNinsorPackages(options?: { force?: boolean }): Promise<DefaultNinsorPackageResult[]> {
  if (!state) throw new Error("default-pi-package-installer: not installed");
  if (!state.profileOptions) throw new Error("app-profile: profile is not initialized");
  const results = await ensureDefaultNinsorPackages({
    ...state.profileOptions,
    force: options?.force === true,
  });
  return results;
}

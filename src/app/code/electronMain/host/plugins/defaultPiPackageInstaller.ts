/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ensureDefaultPiPackages, type DefaultPiPackageResult } from "@app/plugin-host";
import { type AgentHostState } from "../../../../../../packages/agents/main/src/core/stateShape";

let state: AgentHostState | null = null;

export interface InstallDefaultPiPackageInstallerDeps {
  state: AgentHostState;
}

export function installDefaultPiPackageInstaller(deps: InstallDefaultPiPackageInstallerDeps): void {
  if (deps.state) state = deps.state;
}

export function __resetDefaultPiPackageInstallerForTest(): void {
  state = null;
}

export async function installDefaultPiPackages(options?: { force?: boolean }): Promise<DefaultPiPackageResult[]> {
  if (!state) throw new Error("default-pi-package-installer: not installed");
  if (!state.profileOptions) throw new Error("app-profile: profile is not initialized");
  const results = await ensureDefaultPiPackages({
    ...state.profileOptions,
    force: options?.force === true,
  });
  return results;
}

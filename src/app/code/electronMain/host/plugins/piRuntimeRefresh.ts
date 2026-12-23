/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type AgentHostState } from "../../../../../../packages/agents/main/src/core/stateShape";

let state: AgentHostState | null = null;
let piRuntimeCoordinatorImpl: { reloadUntilStable: (check: () => number, reason: string) => Promise<void> } | null = null;

export interface InstallPiRuntimeRefreshDeps {
  state: AgentHostState;
   
  piRuntimeCoordinator: { reloadUntilStable: (check: () => number, reason: string) => Promise<void> };
}

export function installPiRuntimeRefresh(deps: InstallPiRuntimeRefreshDeps): void {
  if (deps.state) state = deps.state;
  if (deps.piRuntimeCoordinator) piRuntimeCoordinatorImpl = deps.piRuntimeCoordinator;
}

export function __resetPiRuntimeRefreshForTest(): void {
  state = null;
  piRuntimeCoordinatorImpl = null;
}

export function refreshPiExtensions(): void {
  if (!state) throw new Error("pi-runtime-refresh: not installed");
  if (!piRuntimeCoordinatorImpl) throw new Error("pi-runtime-refresh: piRuntimeCoordinator not installed");
  if (!state.session) return;
  state.piRefreshPromise = piRuntimeCoordinatorImpl
    .reloadUntilStable(() => state!.toolRegistryRevision, "tool-registry")
    .catch((error) => {
      console.warn("[app] failed to refresh Pi extensions", error);
    });
}

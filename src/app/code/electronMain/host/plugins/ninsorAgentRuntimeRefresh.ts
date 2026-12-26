/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type AgentHostState } from "../../../../platform/agent/node/host/core/stateShape";

let state: AgentHostState | null = null;
let ninsorAgentRuntimeCoordinatorImpl: { reloadUntilStable: (check: () => number, reason: string) => Promise<void> } | null = null;

export interface InstallNinsorRuntimeRefreshDeps {
  state: AgentHostState;
   
  ninsorAgentRuntimeCoordinator: { reloadUntilStable: (check: () => number, reason: string) => Promise<void> };
}

export function installNinsorRuntimeRefresh(deps: InstallNinsorRuntimeRefreshDeps): void {
  if (deps.state) state = deps.state;
  if (deps.ninsorAgentRuntimeCoordinator) ninsorAgentRuntimeCoordinatorImpl = deps.ninsorAgentRuntimeCoordinator;
}

export function __resetNinsorRuntimeRefreshForTest(): void {
  state = null;
  ninsorAgentRuntimeCoordinatorImpl = null;
}

export function refreshNinsorExtensions(): void {
  if (!state) throw new Error("pi-runtime-refresh: not installed");
  if (!ninsorAgentRuntimeCoordinatorImpl) throw new Error("pi-runtime-refresh: ninsorAgentRuntimeCoordinator not installed");
  if (!state.session) return;
  state.ninsorAgentRefreshPromise = ninsorAgentRuntimeCoordinatorImpl
    .reloadUntilStable(() => state!.toolRegistryRevision, "tool-registry")
    .catch((error) => {
      console.warn("[app] failed to refresh Pi extensions", error);
    });
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type AgentHostState } from "../../../../platform/agent/node/host/core/stateShape";

export interface ComputeActiveAdapterIdsDeps {
  state: AgentHostState;
}

export function computeActiveAdapterIds(deps: ComputeActiveAdapterIdsDeps): Set<string> {
  const { state } = deps;
  const ids = new Set<string>();
  for (const entry of state.ninsorAgentExtensionStatuses) {
    if (entry.mode !== "adapter") continue;
    ids.add(entry.id);
    if (entry.adapter) ids.add(entry.adapter.replace(/^app-/, ""));
  }
  return ids;
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type AgentHostState } from "./stateShape";

let state: AgentHostState | null = null;
let captureDeepSeekCapabilityServicesImpl: () => Map<string, unknown> = () => new Map();
let restoreDeepSeekCapabilityServicesImpl: (captured?: Map<string, unknown>) => Promise<void> = async () => undefined;

export interface InstallContextServicesSnapshotDeps {
  state: AgentHostState;
   
  captureDeepSeekCapabilityServices: () => Map<string, unknown>;
   
  restoreDeepSeekCapabilityServices: (captured?: Map<string, unknown>) => Promise<void>;
}

export function installContextServicesSnapshot(deps: InstallContextServicesSnapshotDeps): void {
  if (deps.state) state = deps.state;
  if (deps.captureDeepSeekCapabilityServices) captureDeepSeekCapabilityServicesImpl = deps.captureDeepSeekCapabilityServices;
  if (deps.restoreDeepSeekCapabilityServices) restoreDeepSeekCapabilityServicesImpl = deps.restoreDeepSeekCapabilityServices;
}

export function __resetContextServicesSnapshotForTest(): void {
  state = null;
  captureDeepSeekCapabilityServicesImpl = () => new Map();
  restoreDeepSeekCapabilityServicesImpl = async () => undefined;
}

export function captureReloadableContextServices(): Map<string, unknown> {
  if (!state) throw new Error("context-services-snapshot: not installed");
  const captured = captureDeepSeekCapabilityServicesImpl();
  const workspaceRegistry = state.context?.get("workspaceRegistry");
  if (workspaceRegistry !== undefined) captured.set("workspaceRegistry", workspaceRegistry);
  return captured;
}

export function restoreCapturedContextServices(captured: Map<string, unknown>): void {
  if (!state) throw new Error("context-services-snapshot: not installed");
  if (!state.context) return;
  for (const [serviceKey, service] of captured) {
    if (state.context.get(serviceKey) === undefined) state.context.set(serviceKey, service);
  }
}

export async function restoreDeepSeekCapabilityServices(captured?: Map<string, unknown>): Promise<void> {
  return restoreDeepSeekCapabilityServicesImpl(captured);
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  callPermissionsEvaluate,
  callPermissionsReadMode,
  callPermissionsReadRules,
  callPermissionsWriteMode,
  callPermissionsWriteRules,
  type PermissionMode,
  type PermissionRule,
  type HostProcess,
} from "@ninide/host-runtime";
import {
  permissionHandlers,
  resolvePermissionAction,
  type PermissionAction,
} from "@ninide/auth-permission";

interface BridgeState {
   
  host: HostProcess | null;
   
  available: boolean;
   
  lastFailureMs: number;
   
  readonly backoffMs: number;
}

const INITIAL_STATE: BridgeState = {
  host: null,
  available: true,
  lastFailureMs: 0,
  backoffMs: 5_000,
};

let state: BridgeState = { ...INITIAL_STATE };

export function attachHostCorePermissions(host: HostProcess | null): void {
  state = {
    ...state,
    host,
    available: host !== null,
    lastFailureMs: 0,
  };
}

export function resetAgentPermissionBridge(): void {
  state = { ...INITIAL_STATE };
}

function shouldTryHostCore(): boolean {
  if (!state.host) return false;
  const now = Date.now();
  if (state.lastFailureMs > 0 && now - state.lastFailureMs < state.backoffMs) {
    return false;
  }
  return true;
}

function recordHostCoreFailure(err: unknown): void {
  state = {
    ...state,
    available: false,
    lastFailureMs: Date.now(),
  };
  // eslint-disable-next-line no-console
  console.warn(
    "[agent-permission-bridge] host-core IPC failed, falling back to TS direct:",
    err instanceof Error ? err.message : String(err),
  );
}

function recordHostCoreSuccess(): void {
  if (!state.available || state.lastFailureMs > 0) {
    state = { ...state, available: true, lastFailureMs: 0 };
  }
}

export async function evaluateViaBridge(
  tool: string,
  pattern?: string,
): Promise<PermissionAction | undefined> {
  if (shouldTryHostCore()) {
    try {
      const decision = await callPermissionsEvaluate(state.host!, { tool, pattern });
      recordHostCoreSuccess();
      return decision.action;
    } catch (err) {
      recordHostCoreFailure(err);
       
    }
  }
  return resolvePermissionAction(await permissionHandlers.readRules(), tool, pattern);
}

export async function readRulesViaBridge(): Promise<PermissionRule[]> {
  if (shouldTryHostCore()) {
    try {
      const rules = await callPermissionsReadRules(state.host!);
      recordHostCoreSuccess();
      return rules;
    } catch (err) {
      recordHostCoreFailure(err);
    }
  }
  return permissionHandlers.readRules();
}

export async function writeRulesViaBridge(rules: PermissionRule[]): Promise<void> {
  if (shouldTryHostCore()) {
    try {
      await callPermissionsWriteRules(state.host!, rules);
      recordHostCoreSuccess();
      return;
    } catch (err) {
      recordHostCoreFailure(err);
    }
  }
  return permissionHandlers.writeRules(rules);
}

export async function readModeViaBridge(): Promise<PermissionMode> {
  if (shouldTryHostCore()) {
    try {
      const mode = await callPermissionsReadMode(state.host!);
      recordHostCoreSuccess();
      return mode;
    } catch (err) {
      recordHostCoreFailure(err);
    }
  }
  return permissionHandlers.readMode();
}

export async function writeModeViaBridge(mode: PermissionMode): Promise<void> {
  if (shouldTryHostCore()) {
    try {
      await callPermissionsWriteMode(state.host!, mode);
      recordHostCoreSuccess();
      return;
    } catch (err) {
      recordHostCoreFailure(err);
    }
  }
  return permissionHandlers.writeMode(mode);
}

export const agentPermissionBridge = {
  readRules: readRulesViaBridge,
  writeRules: writeRulesViaBridge,
  readMode: readModeViaBridge,
  writeMode: writeModeViaBridge,
  evaluate: evaluateViaBridge,
} as const;

export function bridgeState(): { hostAttached: boolean; available: boolean; inBackoff: boolean } {
  const inBackoff =
    state.lastFailureMs > 0 && Date.now() - state.lastFailureMs < state.backoffMs;
  return {
    hostAttached: state.host !== null,
    available: state.host !== null && (state.available || !inBackoff),
    inBackoff,
  };
}

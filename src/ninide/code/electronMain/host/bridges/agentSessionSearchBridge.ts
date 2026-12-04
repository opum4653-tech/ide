/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  callSessionSearch,
  callSessionSetRoot,
  type HostProcess,
  type SearchHit,
} from "@ninide/host-runtime";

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

export function attachHostCoreSessionSearch(host: HostProcess | null): void {
  state = { ...state, host, available: host !== null, lastFailureMs: 0 };
}

export function resetAgentSessionSearchBridge(): void {
  state = { ...INITIAL_STATE };
}

function shouldTryHostCore(): boolean {
  if (!state.host) return false;
  const now = Date.now();
  if (state.lastFailureMs > 0 && now - state.lastFailureMs < state.backoffMs) return false;
  return true;
}

function recordHostCoreFailure(err: unknown): void {
  state = { ...state, available: false, lastFailureMs: Date.now() };
  // eslint-disable-next-line no-console
  console.warn(
    "[agent-session-search-bridge] host-core IPC failed, falling back to empty index:",
    err instanceof Error ? err.message : String(err),
  );
}

function recordHostCoreSuccess(): void {
  if (!state.available || state.lastFailureMs > 0) {
    state = { ...state, available: true, lastFailureMs: 0 };
  }
}

export async function sessionSearchViaBridge(query: string, limit?: number): Promise<SearchHit[]> {
  if (shouldTryHostCore()) {
    try {
      const res = await callSessionSearch(state.host!, { query, ...(limit !== undefined ? { limit } : {}) });
      recordHostCoreSuccess();
      return res.hits;
    } catch (err) {
      recordHostCoreFailure(err);
    }
  }
  return [];
}

export async function sessionSetRootViaBridge(sessionsRoot: string): Promise<void> {
  if (shouldTryHostCore()) {
    try {
      await callSessionSetRoot(state.host!, { sessionsRoot });
      recordHostCoreSuccess();
      return;
    } catch (err) {
      recordHostCoreFailure(err);
    }
  }
   
}

export function sessionSearchBridgeState(): { hostAttached: boolean; available: boolean; inBackoff: boolean } {
  const inBackoff = state.lastFailureMs > 0 && Date.now() - state.lastFailureMs < state.backoffMs;
  return {
    hostAttached: state.host !== null,
    available: state.host !== null && (state.available || !inBackoff),
    inBackoff,
  };
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  callSecretsDelete,
  callSecretsGet,
  callSecretsSet,
  type HostProcess,
} from "@ninide/host-runtime";
import { RpcCallError } from "@ninide/shared-error-codes";
import type { SecretRef, SecretStore } from "@ninide/storage";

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

const migratedRefs = new Set<string>();

export function attachHostCoreSecretStore(host: HostProcess | null): void {
  state = {
    ...state,
    host,
    available: host !== null,
    lastFailureMs: 0,
  };
}

export function resetAgentSecretStoreBridge(): void {
  state = { ...INITIAL_STATE };
  migratedRefs.clear();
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
  state = { ...state, available: false, lastFailureMs: Date.now() };
  // eslint-disable-next-line no-console
  console.warn(
    "[agent-secret-store-bridge] host-core IPC failed, falling back to platform store:",
    err instanceof Error ? err.message : String(err),
  );
}

function recordHostCoreSuccess(): void {
  if (!state.available || state.lastFailureMs > 0) {
    state = { ...state, available: true, lastFailureMs: 0 };
  }
}

function isSecretNotFound(err: unknown): boolean {
  return err instanceof RpcCallError && err.errorCode === "SECRET_NOT_FOUND";
}

export class HostCoreSecretStoreBridge implements SecretStore {
  constructor(private readonly fallback: SecretStore) {}

  async put(ref: string, value: string, metadata?: { label?: string }): Promise<SecretRef> {
    if (shouldTryHostCore()) {
      try {
        const res = await callSecretsSet(state.host!, {
          ref,
          value,
          label: metadata?.label,
        });
        recordHostCoreSuccess();
        return {
          ref,
          provider: res.backend,
          ...(metadata?.label ? { label: metadata.label } : {}),
        };
      } catch (err) {
        recordHostCoreFailure(err);
      }
    }
    return this.fallback.put(ref, value, metadata);
  }

  async get(ref: string): Promise<string | undefined> {
    if (shouldTryHostCore()) {
      try {
        const res = await callSecretsGet(state.host!, { ref });
        recordHostCoreSuccess();
        if (res.value != null) return res.value;
      } catch (err) {
         
        if (!isSecretNotFound(err)) recordHostCoreFailure(err);
        else recordHostCoreSuccess();
      }
      return this.migrateFromFallback(ref);
    }
    return this.fallback.get(ref);
  }

  private async migrateFromFallback(ref: string): Promise<string | undefined> {
    if (migratedRefs.has(ref)) return this.fallback.get(ref);
    migratedRefs.add(ref);
    const legacy = await this.fallback.get(ref);
    if (legacy == null) return undefined;
    try {
      await callSecretsSet(state.host!, { ref, value: legacy });
    } catch (err) {
      recordHostCoreFailure(err);
    }
    return legacy;
  }

  async delete(ref: string): Promise<void> {
    if (shouldTryHostCore()) {
      try {
        await callSecretsDelete(state.host!, { ref });
        recordHostCoreSuccess();
        return;
      } catch (err) {
        recordHostCoreFailure(err);
      }
    }
    return this.fallback.delete(ref);
  }
}

export function secretStoreBridgeState(): { hostAttached: boolean; available: boolean; inBackoff: boolean } {
  const inBackoff = state.lastFailureMs > 0 && Date.now() - state.lastFailureMs < state.backoffMs;
  return {
    hostAttached: state.host !== null,
    available: state.host !== null && (state.available || !inBackoff),
    inBackoff,
  };
}

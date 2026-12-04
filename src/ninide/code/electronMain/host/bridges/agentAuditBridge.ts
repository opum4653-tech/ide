/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { appendFile, mkdir, rename } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import type { AuditOutcome } from "@ninide/host-runtime";
import { dirname, join } from "node:path";

import {
  callAuditAppend,
  type AuditEntry,
  type HostProcess,
} from "@ninide/host-runtime";

interface BridgeState {
  host: HostProcess | null;
  available: boolean;
  lastFailureMs: number;
  readonly backoffMs: number;
   
  fallbackPath: string | null;
}

const INITIAL_STATE: BridgeState = {
  host: null,
  available: true,
  lastFailureMs: 0,
  backoffMs: 5_000,
  fallbackPath: null,
};

let state: BridgeState = { ...INITIAL_STATE };

export function attachHostCoreAudit(host: HostProcess | null, options: { fallbackPath?: string } = {}): void {
  state = {
    ...state,
    host,
    available: host !== null,
    lastFailureMs: 0,
    fallbackPath: options.fallbackPath ?? state.fallbackPath,
  };
}

export function resetAgentAuditBridge(): void {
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
    "[agent-audit-bridge] host-core IPC failed, falling back to JSONL:",
    err instanceof Error ? err.message : String(err),
  );
}

function recordHostCoreSuccess(): void {
  if (!state.available || state.lastFailureMs > 0) {
    state = { ...state, available: true, lastFailureMs: 0 };
  }
}

export interface AppendParams {
  kind: string;
  outcome: "allow" | "deny" | "success" | "failure" | "info";
  action: string;
  subject?: string;
  resource?: string;
  reason?: string;
  code?: string;
  provider?: string;
  target?: string;
  tenantId?: string;
  detail?: Record<string, unknown>;
}

export async function auditAppendViaBridge(params: AppendParams): Promise<{ id: string; at: string; hash?: string }> {
  if (shouldTryHostCore()) {
    try {
      const res = await callAuditAppend(state.host!, {
        kind: params.kind,
        outcome: params.outcome,
        action: params.action,
        subject: params.subject,
        resource: params.resource,
        reason: params.reason,
        code: params.code,
        provider: params.provider,
        target: params.target,
      });
      recordHostCoreSuccess();
      return { id: res.id, at: res.at, hash: res.payloadHash };
    } catch (err) {
      recordHostCoreFailure(err);
    }
  }
  return appendToFallbackJsonl(params);
}

async function appendToFallbackJsonl(params: AppendParams): Promise<{ id: string; at: string }> {
  if (!state.fallbackPath) {
     
    return { id: "dropped", at: new Date().toISOString() };
  }
  const at = new Date().toISOString();
  const id = randomUUID();
  const entry: AuditEntry = {
    id,
    at,
    event: params.action,
    outcome: params.outcome as AuditOutcome,
    source: "main",
    ...(params.subject ? { subject: params.subject } : {}),
    detail: {
      kind: (params.kind as AuditEntry["detail"]["kind"]) ?? "other",
      ...(params.tenantId ? { tenantId: params.tenantId } : {}),
      ...(params.resource ? { resource: params.resource } : {}),
      ...(params.reason ? { reason: params.reason } : {}),
      ...(params.code ? { code: params.code } : {}),
      ...(params.provider ? { provider: params.provider } : {}),
      ...(params.target ? { target: params.target } : {}),
    },
    hash: createHash("sha256").update(`${id}|${at}|${params.action}|${params.outcome}`).digest("hex").slice(0, 16),
  };
  const line = JSON.stringify(entry) + "\n";
  await mkdir(dirname(state.fallbackPath), { recursive: true });
  await appendFile(state.fallbackPath, line, "utf-8");
  return { id: entry.id, at: entry.at };
}

export function auditBridgeState(): { hostAttached: boolean; available: boolean; inBackoff: boolean; fallbackConfigured: boolean } {
  const inBackoff = state.lastFailureMs > 0 && Date.now() - state.lastFailureMs < state.backoffMs;
  return {
    hostAttached: state.host !== null,
    available: state.host !== null && (state.available || !inBackoff),
    inBackoff,
    fallbackConfigured: state.fallbackPath !== null,
  };
}

void rename;
void join;

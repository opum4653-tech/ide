/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { pluginReadinessSnapshot } from "./pluginEventBus";
import { type AgentHostState } from "../agent/stateShape";
type SessionEventRecord = any;
import { createDefaultAgentHostState } from "../agent/defaultState";

import { getAgentHostDeps } from "../../common/contracts/hostDeps";
import { createPluginSnapshot, type PluginSnapshot, type PluginSnapshotPackageInput } from "@app/pluginHost";

let state: AgentHostState = createDefaultAgentHostState();
let profilePackages: () => Promise<unknown[]> = async () => [];

export function installPluginState(deps: {
  state: AgentHostState;
  profilePackages: () => Promise<unknown[]>;
}): void {
  if (deps.state) state = deps.state;
  profilePackages = deps.profilePackages as () => Promise<unknown[]>;
}

async function pluginSnapshot(): Promise<PluginSnapshot> {
  const activeServer = getAgentHostDeps().localServer?.getActiveServer?.() as
    | { recoveryStatus?: () => { pending: number; uncertain: number; byMethod: Record<string, number> } }
    | undefined;
  const recovery = activeServer?.recoveryStatus?.() ?? { pending: 0, uncertain: 0, byMethod: {} };
  const packages = state.profileOptions ? await profilePackages() : [];
  return createPluginSnapshot({
    generation: state.pluginReadiness.generation,
    commit: {
      generation: state.pluginCommitGeneration,
      ...(state.lastPluginCommitTransactionId ? { transactionId: state.lastPluginCommitTransactionId } : {}),
      ...(state.lastPluginCommitMarker?.kind ? { kind: state.lastPluginCommitMarker.kind } : {}),
      ...(state.lastPluginCommitMarker?.target ? { target: state.lastPluginCommitMarker.target } : {}),
      ...(state.lastPluginCommitMarker?.committedAt ? { committedAt: state.lastPluginCommitMarker.committedAt } : {}),
      ...(state.lastPluginCommitMarker?.rolledBack ? { rolledBack: true } : {}),
      ...(state.lastPluginCommitMarker?.receipts ? { receipts: state.lastPluginCommitMarker.receipts } : {}),
    },
    readiness: pluginReadinessSnapshot(),
    recovery,
    packages: (packages as any[]).map((entry: any) => {
      return {
        name: entry.name,
        ...(entry.version ? { version: entry.version } : {}),
        expected: (entry as any).manifest.surfaces.map((surface: any) => surface.kind),
        loaded: entry.manifest.loaded,
        ...(entry.manifest.health === "degraded" ? { health: "degraded" as const } : {}),
      };
    }),
  });
}

function pluginEvents(query?: { sessionId?: string; sinceSequence?: number; limit?: number }): SessionEventRecord[] {
  return state.sessionEventLog?.snapshot(query) ?? [];
}

export interface PluginEventLogCursor {
  earliestSequence: number;
  latestSequence: number;
  generation: number;
  available: number;
}

function pluginEventLogCursor(query?: { sessionId?: string }): PluginEventLogCursor {
  const log = state.sessionEventLog;
  if (!log || typeof log.describeCursor !== "function") {
    return { earliestSequence: 0, latestSequence: 0, generation: 0, available: 0 };
  }
  return log.describeCursor(query ?? {});
}

function reportActivePluginTransaction(
  transactionId: string,
  surface: string,
  details?: Record<string, unknown>,
): { ok: true; transactionId: string; surface: string } | { ok: false; error: string } {
  const trimmedSurface = surface.trim();
  if (!trimmedSurface) return { ok: false, error: "surface is required" };
  const transaction = state.activePluginTransactions.get(transactionId);
  if (!transaction) return { ok: false, error: `unknown transaction: ${transactionId}` };
  try {
    transaction.receipt(trimmedSurface, details);
    return { ok: true, transactionId, surface: trimmedSurface };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

function listActivePluginTransactions(): Array<{ transactionId: string; kind: string; target: string; requiredReceipts: readonly string[] }> {
  return Array.from(state.activePluginTransactions.values()).map((transaction) => ({
    transactionId: transaction.transactionId,
    kind: transaction.kind,
    target: transaction.target,
    requiredReceipts: transaction.requiredReceipts,
  }));
}

export {
  pluginSnapshot,
  pluginEvents,
  pluginEventLogCursor,
  reportActivePluginTransaction,
  listActivePluginTransactions,
};

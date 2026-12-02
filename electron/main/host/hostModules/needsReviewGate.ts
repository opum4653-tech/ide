/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface NeedsReviewEntry {
   
  id: string;
   
  packageName?: string;
   
  reason: string;
   
  requestedAt: string;
}

export type NeedsReviewGateVerdict = "allow" | "deny" | "pending";

export interface NeedsReviewGateSnapshot {
  pending: NeedsReviewEntry[];
  approvedIds: string[];
  rejectedIds: string[];
}

export type NeedsReviewGateListener = (snapshot: NeedsReviewGateSnapshot) => void;

export interface NeedsReviewGate {
   
  snapshot(): NeedsReviewGateSnapshot;

  gate(input: { id?: unknown }): NeedsReviewGateVerdict;

  track(entry: NeedsReviewEntry): NeedsReviewGateSnapshot;
   
  approve(id: string): NeedsReviewGateSnapshot;
   
  reject(id: string): NeedsReviewGateSnapshot;
   
  subscribe(listener: NeedsReviewGateListener): () => void;
}

export function createNeedsReviewGate(): NeedsReviewGate {
  const pending = new Map<string, NeedsReviewEntry>();
  const approved = new Set<string>();
  const rejected = new Set<string>();
  const listeners = new Set<NeedsReviewGateListener>();

  const normalizeId = (value: unknown): string =>
    typeof value === "string" ? value.trim() : "";

  const currentSnapshot = (): NeedsReviewGateSnapshot => ({
    pending: [...pending.values()],
    approvedIds: [...approved],
    rejectedIds: [...rejected],
  });

  const emit = (): NeedsReviewGateSnapshot => {
    const snapshot = currentSnapshot();
    for (const listener of listeners) {
      try {
        listener(snapshot);
      } catch (error) {
        console.warn("[ninide] needs-review gate listener failed", error);
      }
    }
    return snapshot;
  };

  return {
    snapshot() {
      return currentSnapshot();
    },
    gate(input) {
      const id = normalizeId(input?.id);
      if (id.length === 0) return "deny";
      if (approved.has(id)) return "allow";
      if (rejected.has(id)) return "deny";

      return "pending";
    },
    track(entry) {
      const id = normalizeId(entry?.id);
      if (id.length === 0) return currentSnapshot();
      if (!pending.has(id) && !approved.has(id) && !rejected.has(id)) {
        pending.set(id, { ...entry, id });
      }
      return emit();
    },
    approve(id) {
      const normalizedId = normalizeId(id);
      if (normalizedId.length === 0) return currentSnapshot();
      if (!pending.has(normalizedId)) {

        return {
          pending: [...pending.values()],
          approvedIds: [...approved],
          rejectedIds: [...rejected],
        };
      }
      pending.delete(normalizedId);
      approved.add(normalizedId);
      rejected.delete(normalizedId);
      return emit();
    },
    reject(id) {
      const normalizedId = normalizeId(id);
      if (normalizedId.length === 0) return currentSnapshot();
      if (!pending.has(normalizedId)) {
        return {
          pending: [...pending.values()],
          approvedIds: [...approved],
          rejectedIds: [...rejected],
        };
      }
      pending.delete(normalizedId);
      rejected.add(normalizedId);
      approved.delete(normalizedId);
      return emit();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export interface NeedsReviewStateSummary {
  pending: NeedsReviewEntry[];
  pendingCount: number;
  approvedCount: number;
  rejectedCount: number;
}

export function summarizeNeedsReviewState(snapshot: NeedsReviewGateSnapshot): NeedsReviewStateSummary {
  return Object.freeze({
    pending: snapshot.pending.map((entry) => Object.freeze({ ...entry })),
    pendingCount: snapshot.pending.length,
    approvedCount: snapshot.approvedIds.length,
    rejectedCount: snapshot.rejectedIds.length,
  });
}

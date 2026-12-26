/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { NinsorAgentExtensionResolution } from "../ninsorAgent/ninsorAgentExtensions";
import type { ExtensionPolicyDecision, ExtensionPolicyInput } from "../permissions/extensionPolicy";
import {
  type NeedsReviewEntry,
  type NeedsReviewGate,
  type NeedsReviewGateSnapshot,
  summarizeNeedsReviewState,
} from "../permissions/needsReviewGate";

export type NeedsReviewEmitFn = (type: "pi/extension-needs-review-pending", payload: NeedsReviewPendingPayload) => void;

export interface NeedsReviewPendingPayload {
  generatedAt: string;
  pendingCount: number;
  approvedCount: number;
  rejectedCount: number;
  pending: NeedsReviewEntry[];
}

function resolveVerdict(input: ExtensionPolicyInput, gate: NeedsReviewGate): "allow" | "deny" | "pending" {

  return gate.gate({ id: input.id });
}

function pushBlockedDiagnostic(
  resolution: NinsorAgentExtensionResolution,
  specId: string,
  reason: string,
  state: "blocked" | "denied",
): void {
  resolution.diagnostics.push({ id: specId, state, error: reason });
}

function dropSpec(resolution: NinsorAgentExtensionResolution, specId: string): void {
  const factoryIndex = resolution.factories.findIndex((entry) => entry.name === specId);
  if (factoryIndex >= 0) resolution.factories.splice(factoryIndex, 1);

  const source = resolution.resolved.find((entry) => entry.id === specId)?.source;
  if (!source) return;
  for (let index = resolution.paths.length - 1; index >= 0; index -= 1) {
    if (resolution.paths[index] === source) resolution.paths.splice(index, 1);
  }
}

export function applyNeedsReviewGate(
  resolution: NinsorAgentExtensionResolution,
  decisions: ReadonlyArray<{ input: ExtensionPolicyInput; decision: ExtensionPolicyDecision }> | null | undefined,
  gate: NeedsReviewGate,
  emit: NeedsReviewEmitFn,
): NinsorAgentExtensionResolution {
  if (Array.isArray(decisions)) {
    for (const { input, decision } of decisions) {
      if (!input || typeof input.id !== "string" || input.id.length === 0) continue;
      if (decision?.action !== "needs-review") continue;

      const verdict = resolveVerdict(input, gate);

      if (verdict === "pending") {

        gate.track({
          id: input.id,
          ...(typeof input.packageName === "string" ? { packageName: input.packageName } : {}),
          reason: decision.reason,
          requestedAt: new Date().toISOString(),
        });
        dropSpec(resolution, input.id);
        pushBlockedDiagnostic(resolution, input.id, decision.reason, "blocked");
        continue;
      }

      if (verdict === "deny") {
        dropSpec(resolution, input.id);
        pushBlockedDiagnostic(resolution, input.id, decision.reason, "denied");
        continue;
      }

    }
  }

  const snapshot: NeedsReviewGateSnapshot = gate.snapshot();
  const summary = summarizeNeedsReviewState(snapshot);
  const payload: NeedsReviewPendingPayload = Object.freeze({
    generatedAt: new Date().toISOString(),
    pendingCount: summary.pendingCount,
    approvedCount: summary.approvedCount,
    rejectedCount: summary.rejectedCount,
    pending: summary.pending,
  });
  emit("pi/extension-needs-review-pending", payload);
  return resolution;
}

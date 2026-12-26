/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { configureAgentHost } from "../../../../platform/agent/common/contracts/hostDeps";
import { casdoorAuth } from "../../casdoor/casdoorAuth";
import { casdoorResources } from "../../casdoor/casdoorResources";
import {
  createWorkerCasdoorAuthAdapter,
  createWorkerCasdoorResourcesAdapter,
  getWorkerMainBridge,
} from "../../agentSlot/workerBridge";
import { countTextTokens } from "../context/tokenCount";
import { beginDiagnosticSpan, endDiagnosticSpan, recordDiagnostic } from "../../diagnostics/flightRecorder";
import { clearPendingBrainContinuation, markPendingBrainContinuation } from "./pendingContinuation";
import { readAgentDefaults } from "../ninsorAgentResources/config";

function resolveBillingAuth() {
  const bridge = getWorkerMainBridge();
  return bridge ? createWorkerCasdoorAuthAdapter(bridge) : casdoorAuth;
}

function resolveBillingResources(): typeof casdoorResources {
  const bridge = getWorkerMainBridge();
  return bridge ? (createWorkerCasdoorResourcesAdapter(bridge) as unknown as typeof casdoorResources) : casdoorResources;
}

let installed = false;

export function installAgentHostAdapter(): void {
  if (installed) return;
  installed = true;
  configureAgentHost({
    diagnostics: {
      beginSpan: (name, metadata) => beginDiagnosticSpan(name, metadata),
      endSpan: (spanId, outcome) => endDiagnosticSpan(spanId, outcome),
      record: (category, event, data) => {
        const level =
          data?.level === "debug" || data?.level === "info" || data?.level === "warn" || data?.level === "error"
            ? data.level
            : "info";
        recordDiagnostic({
          level,
          category: category as "agent",
          message: typeof data?.message === "string" ? data.message : event,
          ...(typeof data?.sessionId === "string" ? { sessionId: data.sessionId } : {}),
          ...(typeof data?.traceId === "string" ? { traceId: data.traceId } : {}),
          ...(data?.meta && typeof data.meta === "object" ? { meta: data.meta as Record<string, unknown> } : {}),
        });
      },
    },
    continuation: {
      markPending: (sessionId) => markPendingBrainContinuation(sessionId),
      clearPending: (sessionId) => clearPendingBrainContinuation(sessionId),
    },
    config: {
      getAutoModeStrategy: async () => (await readAgentDefaults()).autoModeStrategy,
      readDefaults: async () => (await readAgentDefaults()) as unknown as Record<string, unknown>,
    },
    billing: {
      isEnterpriseSignedIn: () => {
        const status = resolveBillingAuth().status();
        return Boolean(
          status.config.configured &&
            status.status === "signed_in" &&
            status.tenantContext.activeTenantId,
        );
      },
      getActiveTenantId: () => resolveBillingAuth().status().tenantContext.activeTenantId ?? undefined,
      countTextTokens: (text) => countTextTokens(text),
      assertRuntimePolicy: (action, target) => resolveBillingResources().assertRuntimePolicy(action, target),
      assertAiModelCapability: (qualifiedModelId) => resolveBillingResources().assertAiModelCapability(qualifiedModelId),
      reserveCredits: (input) => resolveBillingResources().reserveCredits(input),
      settleCredits: (input) => resolveBillingResources().settleCredits(input),
      releaseCredits: (reservationKey) => resolveBillingResources().releaseCredits(reservationKey),
      recordRuntimeUsage: (totalTokens) => resolveBillingResources().recordRuntimeUsage(totalTokens),
    },
  });
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { configureAgentHost } from "../../../platform/agent/common/contracts/hostDeps";
import { validateNavigationUrl } from "../../../platform/agent/common/validation";
import { auditTrail } from "../diagnostics/auditLog";
import { casdoorAuth } from "../authentication/casdoorAuth";
import { casdoorResources } from "../authentication/casdoorResources";
import { collaborationRuntime } from "../collaboration/collaborationRuntime";
import { mountCollaborationPlugin } from "../collaboration/mountCollaboration";
import { beginDiagnosticSpan, endDiagnosticSpan, recordDiagnostic } from "../diagnostics/flightRecorder";
import { writeIncidentReport } from "../diagnostics/incidentWriter";
import { recordAgentActivity } from "../diagnostics/stallWatchdog";
import { clearPendingBrainContinuation, markPendingBrainContinuation } from "../../../platform/agent/node/agent/pendingContinuation";
import { countTextTokens } from "../../../platform/agent/node/context/tokenCount";
import { readAgentDefaults } from "../../../platform/agent/node/resources/config";
import { getActiveHarnessServer } from "../localServer/agentServer";
import { getWorkspaceAnalysisStatus } from "../window/projectAnalyzer";
import {
  createWorkerCasdoorAuthAdapter,
  createWorkerCasdoorResourcesAdapter,
  dispatchComputerUseActionViaBridge,
  dispatchExternalBrowserActionViaBridge,
  getMainPlatformHandlers,
  getMainWindowViaBridge,
  getWorkerMainBridge,
  isAgentWorkerProcess,
  openExternalUrlViaBridge,
  relaunchAppViaBridge,
  resolveUserDataDir,
  trashItemViaBridge,
} from "./workerBridge";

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
          ...(typeof data?.stack === "string" ? { stack: data.stack } : {}),
          ...(typeof data?.activeTool === "string" ? { activeTool: data.activeTool } : {}),
          ...(typeof data?.durationMs === "number" ? { durationMs: data.durationMs } : {}),
        });
      },
      writeIncident: (kind, input) => {
        writeIncidentReport({
          kind: kind as Parameters<typeof writeIncidentReport>[0]["kind"],
          summary: typeof input.summary === "string" ? input.summary : kind,
          ...(typeof input.category === "string" ? { category: input.category as "agent" } : {}),
          ...(typeof input.sessionId === "string" ? { sessionId: input.sessionId } : {}),
          ...(typeof input.stack === "string" ? { stack: input.stack } : {}),
        });
      },
      recordActivity: (input) => {
        recordAgentActivity({
          sessionId: input.sessionId,
          eventType: input.eventType ?? "unknown",
          ...(input.activeTool !== undefined ? { activeTool: input.activeTool } : {}),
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
    auth: {
      status: () => resolveBillingAuth().status(),
      getAccessToken: () => resolveBillingAuth().getAccessToken(),
      onStatusChange: (listener) => resolveBillingAuth().onStatusChange(listener),
      getCommercialModelCatalog: () => resolveBillingResources().getCommercialModelCatalog(),
    },
    platform: {
      getMainWindow: () => getMainWindowViaBridge(),
      resolveUserDataDir: () => resolveUserDataDir(),
      openExternalUrl: (url) => openExternalUrlViaBridge(url),
      relaunchApp: () => relaunchAppViaBridge(),
      exitApp: (code) => {
        getMainPlatformHandlers().exit?.(code);
      },
      isWorkerProcess: () => isAgentWorkerProcess(),
      trashItem: (absPath) => trashItemViaBridge(absPath),
      getWorkspaceAnalysis: (cwd) => getWorkspaceAnalysisStatus(cwd),
    },
    audit: {
      record: (entry) => {
        void auditTrail.record({ ...entry, source: entry.source ?? "main" }).catch((error: unknown) => console.warn("[audit] record failed", error));
      },
    },
    browser: {
      dispatchAction: (action, params) => dispatchExternalBrowserActionViaBridge(action, params),
      validateNavigationUrl: (url) => validateNavigationUrl(url),
    },
    computerUse: {
      isSupported: () => process.platform === "win32",
      observe: (options = {}) => dispatchComputerUseActionViaBridge("observe", options as Record<string, unknown>),
      executeAction: (action) => dispatchComputerUseActionViaBridge("executeAction", action as unknown as Record<string, unknown>),
      setOverlayState: async (update) => {
        await dispatchComputerUseActionViaBridge("setOverlayState", update as unknown as Record<string, unknown>);
      },
      checkInterrupt: () => ({ interrupted: false }),
      clearInterrupt: async () => {
        await dispatchComputerUseActionViaBridge("clearInterrupt", {}).catch(() => undefined);
      },
      pauseMonitoring: async () => {
        await dispatchComputerUseActionViaBridge("pauseMonitoring", {}).catch(() => undefined);
      },
    },
    collaboration: {
      getIdentitySnapshot: () => {
        const snap = collaborationRuntime.snapshot().data.identity;
        return { id: snap.id, handle: snap.handle, displayName: snap.displayName };
      },
      getRuntime: () => collaborationRuntime,
      mountRuntime: (ctx, deps) => mountCollaborationPlugin(ctx, deps as Parameters<typeof mountCollaborationPlugin>[1]),
    },
    localServer: {
      getActiveServer: () => getActiveHarnessServer(),
    },
  });
}

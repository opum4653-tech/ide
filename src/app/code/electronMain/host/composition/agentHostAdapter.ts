/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { configureAgentHost } from "../../../../../../packages/agents/contracts/src/hostDeps";
import { beginDiagnosticSpan, endDiagnosticSpan, recordDiagnostic } from "../../diagnostics/flightRecorder";
import { clearPendingBrainContinuation, markPendingBrainContinuation } from "./pendingContinuation";
import { readAgentDefaults } from "../piResources/config";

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
  });
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { runWithSelfHealing, type SelfHealingSession } from "../../../../src/app/code/electronMain/host/providers/failoverPolicy";
import { markPendingBrainContinuation } from "../../../../src/app/code/electronMain/host/composition/pendingContinuation";
import { clearActiveRetryStatus, emitRetryStatusStart } from "../../../../src/app/code/electronMain/host/composition/retryStatus";
import { runWithStreamIdleWatchdog } from "../../../../src/app/code/electronMain/host/composition/streamWatchdog";
import { getAgentRuntimeConfig } from "./core/agentRuntimeConfig";
import type { AgentHostState } from "./core/stateShape";

export function createSelfHealingHooks<T>(opts: {
  state: AgentHostState;
  targetSession: NonNullable<AgentHostState["session"]>;
  signal: AbortSignal | undefined;
  emitPluginEvent: (type: string, payload: unknown) => void;
  emitRendererEvent: (channel: string, payload: unknown) => void;
  execute: () => Promise<T>;
}): Parameters<typeof runWithSelfHealing<T>>[0] {
  const { state, targetSession, signal, emitPluginEvent, emitRendererEvent, execute } = opts;
  const autoRetryEnabled = getAgentRuntimeConfig().autoRetryOnFailure;
  const sessionAutoRetryActive = Boolean((targetSession as { autoRetryEnabled?: boolean }).autoRetryEnabled);
  let emittedTransientRetry = false;
  return {
    session: targetSession as unknown as SelfHealingSession,
    runtime: state.modelRuntime,
    signal,
    fallbackModel: state.model as unknown as Parameters<typeof runWithSelfHealing>[0]["fallbackModel"],
    // Delegate same-model transient retries to pi-coding-agent when session.autoRetryEnabled is active;
    // only run fallback same-model retries when native SDK auto-retry is disabled.
    maxSameModelRetries: autoRetryEnabled && !sessionAutoRetryActive ? 3 : 0,
    execute: async () => {
      try {
        return await runWithStreamIdleWatchdog({
          sessionId: targetSession.sessionId,
          enabled: getAgentRuntimeConfig().autoRetryOnFailure,
          signal,
          abortSession: () => {
            // Suppress premature pi://complete(aborted) while runWithSelfHealing performs its retry.
            markPendingBrainContinuation(targetSession.sessionId);
            return targetSession.abort?.();
          },
          execute,
        });
      } finally {
        if (emittedTransientRetry) {
          emittedTransientRetry = false;
          clearActiveRetryStatus(targetSession.sessionId, emitRendererEvent);
        }
      }
    },
    onCompactionRecovery: ({ reason }: { reason: string }) => {
      emitPluginEvent("agent/self-healed", {
        sessionId: targetSession.sessionId,
        kind: "context_compaction",
        reason,
      });
    },
    onTransientRetry: ({
      modelId,
      attempt,
      maxAttempts,
      delayMs,
      reason,
    }: {
      modelId: string;
      attempt: number;
      maxAttempts: number;
      delayMs: number;
      reason: string;
    }) => {
      emittedTransientRetry = true;
      emitPluginEvent("agent/self-healed", {
        sessionId: targetSession.sessionId,
        kind: "transient_retry",
        modelId,
        attempt,
        maxAttempts,
        delayMs,
        reason,
      });
      emitRetryStatusStart(targetSession.sessionId, emitRendererEvent, {
        attempt,
        maxAttempts,
        delayMs,
        reason,
      });
    },
    onModelFailover: ({
      fromModelId,
      toModelId,
      model,
      reason,
    }: {
      fromModelId: string;
      toModelId: string;
      model: unknown;
      reason: string;
    }) => {
      if (targetSession === state.session) state.model = model as never;
      emitPluginEvent("agent/failover", {
        sessionId: targetSession.sessionId,
        fromModelId,
        toModelId,
        reason,
      });
      emitRendererEvent("pi://provider-failover", {
        sessionId: targetSession.sessionId,
        fromModelId,
        toModelId,
        reason,
      });
    },
  };
}

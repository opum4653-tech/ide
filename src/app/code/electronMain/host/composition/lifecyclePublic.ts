/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { boundEventPayload } from "@app/plugin-host";
import { casdoorAuth } from "../../casdoor/casdoorAuth";
import { createWorkerCasdoorAuthAdapter, getWorkerMainBridge } from "../../agentSlot/workerBridge";
import { disposeInternal } from "../../../../../../packages/agents/main/src/core/disposeInternal";
import { init as initImpl } from "../../../../../../packages/agents/main/src/core/initOrchestration";
import { rebindSession as rebindSessionImpl } from "../sessions/sessionRebind";
import { resolveUiRequest as resolveUiRequestImpl } from "../../../../../../packages/agents/main/src/core/uiRequestResolver";
import { telemetrySink as telemetrySinkImpl } from "../../../../../../packages/agents/main/src/core/telemetrySink";
import {
  assistantMessageText as assistantMessageTextImpl,
  createTeamRunner as createTeamRunnerImpl,
} from "../../../../../../packages/agents/main/subagents/orchestration/src/team";
import {
  __registerDefaultRendererEventEmitter,
  __registerDefaultState,
  __registerDefaultCasdoorStatus,
} from "../permissions/workbenchScopeSync";
import { __registerDefaultState as __registerDefaultDshState } from "../../../../../../packages/agents/main/src/core/dshBridgeHelpers";
import type { AppTelemetrySink } from "../pi/piTelemetryBridge";
import type { SessionEventRecord } from "../../session/sessionEventLog";
import type { AgentHostState } from "../../../../../../packages/agents/main/src/core/stateShape";

let rendererEventEmitter: ((channel: string, payload: unknown) => void) | null = null;
let lifecycleState: AgentHostState | null = null;
const rendererSessionSequences = new Map<string, number>();

const REPLAYABLE_RENDERER_CHANNELS = new Set([
  "pi://update",
  "pi://complete",
  "pi://turn-error",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sessionIdFromPayload(value: unknown): string | undefined {
  const sessionId = isRecord(value) ? value.sessionId : undefined;
  return typeof sessionId === "string" && sessionId.length > 0 ? sessionId : undefined;
}

export function bindRendererEventEmitter(emitter: (channel: string, payload: unknown) => void): () => void {
  rendererEventEmitter = emitter;
  return () => { if (rendererEventEmitter === emitter) rendererEventEmitter = null; };
}

export function emitRendererEvent(channel: string, payload: unknown): void {
  const bounded = boundEventPayload(payload).value;
  if (!REPLAYABLE_RENDERER_CHANNELS.has(channel) || !lifecycleState) {
    rendererEventEmitter?.(channel, bounded);
    return;
  }

  const sessionId = sessionIdFromPayload(bounded);
  const sequence = ++lifecycleState.eventSequence;
  const sessionSequence = sessionId
    ? (rendererSessionSequences.get(sessionId) ?? 0) + 1
    : undefined;
  if (sessionId) rendererSessionSequences.set(sessionId, sessionSequence!);
  const timestamp = new Date().toISOString();
  const enriched = isRecord(bounded)
    ? {
        ...bounded,
        eventVersion: 1 as const,
        sequence,
        ...(sessionSequence === undefined ? {} : { sessionSequence }),
        timestamp,
      }
    : bounded;
  const record: SessionEventRecord = {
    eventVersion: 1,
    sequence,
    ...(sessionSequence === undefined ? {} : { sessionSequence }),
    timestamp,
    type: `renderer/${channel}`,
    ...(sessionId ? { sessionId } : {}),
    payload: enriched,
  };
  try {
    lifecycleState.sessionEventLog?.append(record);
  } catch {
     
  }
  rendererEventEmitter?.(channel, enriched);
}

__registerDefaultRendererEventEmitter(emitRendererEvent);
__registerDefaultCasdoorStatus(() => {
  const bridge = getWorkerMainBridge();
  return (bridge ? createWorkerCasdoorAuthAdapter(bridge) : casdoorAuth).status() as never;
});

export function registerLifecycleDefaultState(state: AgentHostState): void {
  lifecycleState = state;
  __registerDefaultState(state);
  __registerDefaultDshState(state);
}

export function dispose(enqueueLifecycle: <T>(op: () => Promise<T>) => Promise<T>): () => Promise<void> {
  return () => enqueueLifecycle(disposeInternal);
}

export function init(opts?: { cwd?: string; sessionPath?: string; force?: boolean; traceId?: string; sessionId?: string }): Promise<void> {
  return initImpl(opts);
}

export { rebindSessionImpl as rebindSession };
export { resolveUiRequestImpl as resolveUiRequest };
export function telemetrySink(): AppTelemetrySink | undefined { return telemetrySinkImpl(); }
export function assistantMessageText(messages: unknown): string { return assistantMessageTextImpl(messages); }
export function createTeamRunner(modelRuntime: any, cwd: string, getModel: () => any): any {
  return createTeamRunnerImpl(modelRuntime, cwd, getModel);
}

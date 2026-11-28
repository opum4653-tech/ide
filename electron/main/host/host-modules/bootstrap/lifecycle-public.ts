 











import { boundEventPayload } from "@ninide/plugin-host";
import { casdoorAuth } from "../../../casdoor/casdoor-auth";
import { disposeInternal } from "../dispose-internal";
import { init as initImpl } from "../init-orchestration";
import { rebindSession as rebindSessionImpl } from "../session-rebind";
import { resolveUiRequest as resolveUiRequestImpl } from "../ui-request-resolver";
import { telemetrySink as telemetrySinkImpl } from "../telemetry-sink";
import {
  assistantMessageText as assistantMessageTextImpl,
  createTeamRunner as createTeamRunnerImpl,
} from "../team-runner";
import {
  __registerDefaultRendererEventEmitter,
  __registerDefaultState,
  __registerDefaultCasdoorStatus,
} from "../workbench-scope-sync";
import { __registerDefaultState as __registerDefaultDshState } from "../dsh-bridge-helpers";
import type { NinIDETelemetrySink } from "../../pi-telemetry-bridge";
import type { SessionEventRecord } from "../../../session/session-event-log";
import type { AgentHostState } from "../_state-shape";

 
let rendererEventEmitter: ((channel: string, payload: unknown) => void) | null = null;
let lifecycleState: AgentHostState | null = null;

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
    ? (lifecycleState.sessionSequences.get(sessionId) ?? 0) + 1
    : undefined;
  if (sessionId) lifecycleState.sessionSequences.set(sessionId, sessionSequence!);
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
__registerDefaultCasdoorStatus(() => casdoorAuth.status());

 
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
export function telemetrySink(): NinIDETelemetrySink | undefined { return telemetrySinkImpl(); }
export function assistantMessageText(messages: unknown): string { return assistantMessageTextImpl(messages); }
export function createTeamRunner(modelRuntime: any, cwd: string, getModel: () => any): any {
  return createTeamRunnerImpl(modelRuntime, cwd, getModel);
}

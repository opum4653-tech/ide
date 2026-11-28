 











import type { AgentHostState } from "../_state-shape";
import type { TeamRunner } from "@ninide/team-team";
import type { Model } from "@earendil-works/pi-ai";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import type { NinIDETelemetrySink } from "../../pi-telemetry-bridge";

import { telemetrySink as telemetrySinkImpl } from "../telemetry-sink";
import {
  assistantMessageText as assistantMessageTextImpl,
  createTeamRunner as createTeamRunnerImpl,
} from "../team-runner";
import { disposeInternal } from "../dispose-internal";

import {
  __registerDefaultRendererEventEmitter,
  __registerDefaultState,
  __registerDefaultCasdoorStatus,
} from "../workbench-scope-sync";
import { __registerDefaultState as __registerDefaultDshState } from "../dsh-bridge-helpers";
import { casdoorAuth } from "../../../casdoor/casdoor-auth";

let rendererEventEmitter: ((channel: string, payload: unknown) => void) | null = null;

export function buildLifecycleEmitterFacade(state: AgentHostState) {
   
  function bindRendererEventEmitter(emitter: (channel: string, payload: unknown) => void): () => void {
    rendererEventEmitter = emitter;
    return () => { if (rendererEventEmitter === emitter) rendererEventEmitter = null; };
  }
  function emitRendererEvent(channel: string, payload: unknown): void {
    rendererEventEmitter?.(channel, payload);
  }

   
   
  __registerDefaultRendererEventEmitter(emitRendererEvent);
  __registerDefaultState(state);
  __registerDefaultCasdoorStatus(() => casdoorAuth.status());
  __registerDefaultDshState(state);

  return {
    bindRendererEventEmitter,
    emitRendererEvent,
    dispose: (enqueueLifecycle: <T>(op: () => Promise<T>) => Promise<T>) =>
      () => enqueueLifecycle(disposeInternal),
    telemetrySink: (): NinIDETelemetrySink | undefined => telemetrySinkImpl(),
    createTeamRunner: (modelRuntime: ModelRuntime, cwd: string, getModel: () => Model<any> | undefined): TeamRunner =>
      createTeamRunnerImpl(modelRuntime, cwd, getModel),
    assistantMessageText: (messages: unknown): string => assistantMessageTextImpl(messages),
  };
}

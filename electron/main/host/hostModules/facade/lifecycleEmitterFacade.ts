/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentHostState } from "../stateShape";
import type { TeamRunner } from "@ninide/team-team";
import type { Model } from "@earendil-works/pi-ai";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import type { NinIDETelemetrySink } from "../../piTelemetryBridge";

import { telemetrySink as telemetrySinkImpl } from "../telemetrySink";
import {
  assistantMessageText as assistantMessageTextImpl,
  createTeamRunner as createTeamRunnerImpl,
} from "../teamRunner";
import { disposeInternal } from "../disposeInternal";

import {
  __registerDefaultRendererEventEmitter,
  __registerDefaultState,
  __registerDefaultCasdoorStatus,
} from "../workbenchScopeSync";
import { __registerDefaultState as __registerDefaultDshState } from "../dshBridgeHelpers";
import { casdoorAuth } from "../../../casdoor/casdoorAuth";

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

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Context } from "@app/cordis";
import { bindCapabilityEventBridge } from "../core/capabilityEventBridge";
import { clonePayload } from "../plugins/pluginEventBus";
import { type AgentHostState } from "../../../../../../packages/agents/main/src/core/stateShape";

export const FORWARDED_REMOTE_EVENTS = [
  "agent-preset/selected",
  "commands/change",
  "credentials/reference-updated",
  "cordis/request-run",
  "cordis/request-run-resolved",
  "cordis/dynamic-package",
  "cordis/dynamic-retract",
  "cordis/inspect-query",
  "cordis/inspect-query-resolved",
  "llm/adapters-updated",
  "settings/document-updated",
  "workspace/changed",
] as const;

export type ForwardedRemoteEvent = (typeof FORWARDED_REMOTE_EVENTS)[number];

export interface WireForwardedEventsDeps {
  state: AgentHostState;
  context: Context;
  emitRendererEvent: (channel: string, payload: unknown) => void;
  emitPluginEvent: (type: string, payload: unknown) => void;
}

export function wireForwardedEvents(deps: WireForwardedEventsDeps): void {
  const { state, context, emitRendererEvent, emitPluginEvent } = deps;

  for (const eventName of FORWARDED_REMOTE_EVENTS) {
    context.on(eventName, (...args: unknown[]) => {
      emitRendererEvent("app://plugin-event", {
        eventVersion: 1,
        type: eventName,
        payload: { args: clonePayload(args) },
      });
    });
  }

  state.capabilityEventBridgeUnsubscribe = bindCapabilityEventBridge({
    context,
    getSessionId: () => state.session?.sessionId,
    emitPluginEvent,
    emitRendererEvent,
  });
}

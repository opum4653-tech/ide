/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";

import { confirmGateAllows } from "../permissions/hookPermission";
import type { AgentSession, ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import type { AgentHostPendingUiRequest } from "../../../../platform/agent/node/host/core/stateShape";

export interface ProvideRpcUiContextDeps {
   
  context: { provide: (key: string, value: unknown) => void };
   
  session: AgentSession;

  state: {
    pendingUiRequests: Map<string, AgentHostPendingUiRequest>;
    extensionEditorText: Map<string, string>;
    extensionToolsExpanded: Map<string, boolean>;
  };
   
  emitPluginEvent: (channel: string, payload: unknown) => void;
   
  emitRendererEvent: (channel: string, payload: unknown) => void;

  questionAnswer: (value: unknown, fallback?: string) => string | undefined;

  createAppRpcUiContext: (args: unknown) => unknown;
  ninsorAgentGeneration?: number;
}

function makeRequestId(sessionId: string, kind: string): string {
  return `${sessionId}:${kind}:${randomUUID()}`;
}

export function provideRpcUiContext(deps: ProvideRpcUiContextDeps): ExtensionUIContext {
  const { context, session, state, emitPluginEvent, emitRendererEvent, questionAnswer, createAppRpcUiContext } = deps;

  const generation = deps.ninsorAgentGeneration;

  const uiContext = (createAppRpcUiContext as any)({
    sessionId: session.sessionId,
    select: async (title: string, options: ReadonlyArray<unknown>) =>
      new Promise<string | undefined>((resolve) => {
        const requestId = makeRequestId(session.sessionId, "select");
        state.pendingUiRequests.set(requestId, { kind: "question", sessionId: session.sessionId, generation, resolve: (value) => resolve(questionAnswer(value, title)) });
        emitPluginEvent("session/question", { requestId, sessionId: session.sessionId, title, questionCount: 1, optionCount: options.length });
        emitRendererEvent("pi://question", {
          requestId,
          sessionId: session.sessionId,
          toolCallId: "",
          title,
          questions: [{ id: requestId, question: title, options }],
        });
      }),
    confirm: async (title: string, message: string) => {
      if (await confirmGateAllows()) {
        return true;
      }

      return await new Promise<boolean>((resolve) => {
        const requestId = makeRequestId(session.sessionId, "confirm");
        state.pendingUiRequests.set(requestId, { kind: "permission", sessionId: session.sessionId, generation, resolve: (value) => resolve(value === true) });
        emitPluginEvent("session/permission", { requestId, sessionId: session.sessionId, title, hasMessage: Boolean(message), optionCount: 2 });
        emitRendererEvent("pi://permission", {
          requestId,
          sessionId: session.sessionId,
          toolCallId: "",
          title,
          message,
          options: [
            { optionId: "allow", kind: "allow", title: message || title },
            { optionId: "deny", kind: "deny", title: "Deny" },
          ],
        });
      });
    },
    input: async (title: string, placeholder: string) =>
      new Promise<string | undefined>((resolve) => {
        const requestId = makeRequestId(session.sessionId, "input");
        state.pendingUiRequests.set(requestId, { kind: "question", sessionId: session.sessionId, generation, resolve: (value) => resolve(questionAnswer(value, placeholder || title)) });
        emitPluginEvent("session/question", { requestId, sessionId: session.sessionId, title, questionCount: 1, optionCount: 0, input: true });
        emitRendererEvent("pi://question", {
          requestId,
          sessionId: session.sessionId,
          toolCallId: "",
          title,
          questions: [{ id: requestId, question: placeholder || title, options: [] }],
        });
      }),
    editor: async (title: string, prefill: string) =>
      new Promise<string | undefined>((resolve) => {
        const requestId = makeRequestId(session.sessionId, "editor");
        state.pendingUiRequests.set(requestId, { kind: "question", sessionId: session.sessionId, generation, resolve: (value) => resolve(questionAnswer(value, title)) });
        emitPluginEvent("session/question", { requestId, sessionId: session.sessionId, title, questionCount: 1, optionCount: 0, input: true, editor: true, prefill });
        emitRendererEvent("pi://question", {
          requestId,
          sessionId: session.sessionId,
          toolCallId: "",
          title,
          questions: [{ id: requestId, question: title, options: [], prefill }],
        });
      }),
    emit: (payload: { method?: string; message?: string; type?: string; [key: string]: unknown }) => {
      if (payload.method === "notify") {
        emitRendererEvent("pi://notification", { sessionId: session.sessionId, message: payload.message, type: payload.type });
        return;
      }
      emitRendererEvent("pi://extension-ui", payload);
    },
    getEditorText: () => state.extensionEditorText.get(session.sessionId) ?? "",
    setEditorText: (text: string) => {
      state.extensionEditorText.set(session.sessionId, text);
      emitRendererEvent("pi://extension-ui", { sessionId: session.sessionId, method: "setEditorText", text });
    },
    getToolsExpanded: () => state.extensionToolsExpanded.get(session.sessionId) ?? false,
    setToolsExpanded: (expanded: boolean) => {
      state.extensionToolsExpanded.set(session.sessionId, expanded);
      emitRendererEvent("pi://extension-ui", { sessionId: session.sessionId, method: "setToolsExpanded", expanded });
    },
  });

  context.provide("ninsorAgentUi", uiContext);
  return uiContext as any;
}

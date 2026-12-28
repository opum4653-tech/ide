/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type AgentHostState, type AgentHostUiRequestValue } from "./stateShape";

let state: AgentHostState | null = null;

let emitPluginEventImpl: (type: string, payload: unknown) => void = () => undefined;

let emitRendererEventImpl: (channel: string, payload: unknown) => void = () => undefined;
let permissionReadRulesImpl: () => Promise<any[]> = async () => [];
let permissionWriteRulesImpl: (rules: any[]) => Promise<void> = async () => undefined;
let permissionRuleWriteQueue: Promise<void> = Promise.resolve();

export interface InstallUiRequestResolverDeps {
  state: AgentHostState;
  emitPluginEvent: (type: string, payload: unknown) => void;
  emitRendererEvent: (channel: string, payload: unknown) => void;
  permissionReadRules: () => Promise<any[]>;
  permissionWriteRules: (rules: any[]) => Promise<void>;
}

export function installUiRequestResolver(deps: InstallUiRequestResolverDeps): void {
  if (deps.state) state = deps.state;
  if (deps.emitPluginEvent) emitPluginEventImpl = deps.emitPluginEvent;
  if (deps.emitRendererEvent) emitRendererEventImpl = deps.emitRendererEvent;
  if (deps.permissionReadRules) permissionReadRulesImpl = deps.permissionReadRules;
  if (deps.permissionWriteRules) permissionWriteRulesImpl = deps.permissionWriteRules;
}

export function __resetUiRequestResolverForTest(): void {
  state = null;
  emitPluginEventImpl = () => undefined;
  emitRendererEventImpl = () => undefined;
  permissionReadRulesImpl = async () => [];
  permissionWriteRulesImpl = async () => undefined;
  permissionRuleWriteQueue = Promise.resolve();
}

/**
 * Resolve a pending UI request.
 *
 * @returns true if found and resolved, false if requestId is not in state.pendingUiRequests.
 */
export function resolveUiRequest(requestId: string, value: AgentHostUiRequestValue): boolean {
  if (!state) throw new Error("ui-request-resolver: not installed");
  const request = state.pendingUiRequests.get(requestId);
  if (!request || request.generation !== undefined && request.generation !== state.ninsorAgentGeneration) {
    if (request) state.pendingUiRequests.delete(requestId);
    return false;
  }
  state.pendingUiRequests.delete(requestId);
  if (request.kind === "permission" && request.permission) {
    const decision = value && typeof value === "object" && "decision" in value
      ? (value as any).decision
      : value === true ? "allow" : "deny";
    if (decision === "allow_always" || decision === "allow_session") {
      const pattern = request.permission?.pattern;
      const toolName = request.permission?.toolName ?? "";
      const rule = { action: "allow" as const, tool: toolName, ...(pattern ? { pattern } : {}) };
      if (decision === "allow_always") {
        permissionRuleWriteQueue = permissionRuleWriteQueue
          .then(async () => {
            const rules = await permissionReadRulesImpl();
            await permissionWriteRulesImpl([...rules, rule]);
          })
          .catch((error: unknown) => console.warn("[app] failed to persist hook permission", error));
      }
      state.hookPermissionSessionRules.set(request.sessionId, [
        ...(state.hookPermissionSessionRules.get(request.sessionId) ?? []),
        rule,
      ]);
    }
  }
  const permissionDecision = request.kind === "permission"
    ? value && typeof value === "object" && "decision" in value
      ? (value as any).decision
      : value === true ? "allow" : "deny"
    : undefined;
  emitRendererEventImpl("pi://request-resolved", {
    kind: request.kind,
    requestId,
    sessionId: request.sessionId,
  });
  emitPluginEventImpl(
    request.kind === "permission" ? "session/permission-resolved" : "session/question-resolved",
    {
      requestId,
      sessionId: request.sessionId,
      answered: value !== undefined,
      ...(typeof value === "boolean" ? { approved: value } : {}),
      ...(permissionDecision ? { approved: permissionDecision !== "deny", decision: permissionDecision } : {}),
      ...(typeof value === "string" ? { answerLength: value.length } : {}),
      ...(value && typeof value === "object" && "answers" in value
        ? { answerCount: Object.keys((value as any).answers).length }
        : {}),
    },
  );
  request.resolve(value);
  return true;
}

export function cancelPendingUiRequestsForSession(sessionId?: string): number {
  if (!state) return 0;
  let cancelled = 0;
  for (const [requestId, request] of [...state.pendingUiRequests.entries()]) {
    if (sessionId && request.sessionId !== sessionId) continue;
    state.pendingUiRequests.delete(requestId);
    emitRendererEventImpl("pi://request-resolved", {
      kind: request.kind,
      requestId,
      sessionId: request.sessionId,
      cancelled: true,
    });
    request.resolve(undefined);
    cancelled += 1;
  }
  return cancelled;
}

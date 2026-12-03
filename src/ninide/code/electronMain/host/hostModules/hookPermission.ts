/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { resolvePermissionAction } from "@ninide/auth-permission";
import { agentPermissionBridge } from "../agentPermissionBridge";
import {
  evaluateExecutionScope,
  extractTargetPathFromToolRequest,
  getExecutionScope,
} from "../executionScope";
import { isToolReadonly } from "../extensions/toolSafety";
type HookPermissionDecision = any;
type HookPermissionRequest = any;

import { type AgentHostState } from "./stateShape";
import { createDefaultAgentHostState } from "./defaultState";

function modeGate(
  mode: string | undefined,
  toolName: string,
  ruleDecision: "allow" | "deny" | "ask" | undefined,
): "allow" | "deny" | "ask" | undefined {
  if (mode === "agent" || mode === "bypassPermissions" || mode === "acceptEdits" || mode === "dontAsk") {
    return ruleDecision === "deny" ? "deny" : "allow";
  }
  if ((mode === "plan" || mode === "ask" || mode === "default") && !isToolReadonly(toolName)) {
    return "ask";
  }
  if (mode === "debug") {
    if (isToolReadonly(toolName)) return "allow";
    return ruleDecision ?? "ask";
  }

  return ruleDecision;
}

let state: AgentHostState = createDefaultAgentHostState();
let emitPluginEvent: (type: string, payload: unknown) => void;
let emitRendererEvent: (channel: string, payload: unknown) => void;

export function installHookPermission(deps: {
  state: AgentHostState;
  emitPluginEvent: (type: string, payload: unknown) => void;
  emitRendererEvent: (channel: string, payload: unknown) => void;
}): void {
  if (deps.state) state = deps.state;
  if (deps.emitPluginEvent) emitPluginEvent = deps.emitPluginEvent;
  if (deps.emitRendererEvent) emitRendererEvent = deps.emitRendererEvent;
}

async function requestHookPermission(title: string, message: string, request?: any): Promise<any> {
  if (!request) return "deny";
  const scope = getExecutionScope();
  if (scope === "full_access") {
    return "allow";
  }
  const sessionId =
    typeof request.sessionId === "string" && request.sessionId
      ? request.sessionId
      : state.session?.sessionId;
  if (!sessionId) return "deny";
  const sessionCwd =
    (typeof request.cwd === "string" && request.cwd ? request.cwd : undefined) ??
    (state.resolveSession?.(sessionId) as { cwd?: string } | null)?.cwd ??
    state.cwd;
   
  let currentMode: string | undefined;
  try { currentMode = await agentPermissionBridge.readMode(); } catch { currentMode = undefined; }
   
  const applyMode = (decision: "allow" | "deny" | "ask" | undefined): "allow" | "deny" | "ask" | undefined =>
    decision === "allow" ? modeGate(currentMode, request.toolName, "allow") : decision;
  const sessionDecision = applyMode(resolvePermissionAction(state.hookPermissionSessionRules.get(sessionId) ?? [], request.toolName, request.pattern));
  if (sessionDecision === "deny") return "deny";
  if (sessionDecision === "allow") return "allow";
  const persistentDecision = applyMode(resolvePermissionAction(await agentPermissionBridge.readRules(), request.toolName, request.pattern));
  if (persistentDecision === "deny") return "deny";
  if (persistentDecision === "allow") return "allow";
   
  const gated = modeGate(currentMode, request.toolName, undefined);
  const targetPath = extractTargetPathFromToolRequest(request);
  const registry = state.context?.get("workspaceRegistry") as
    | { list: () => ReadonlyArray<{ path: string }> }
    | undefined;
  const projectRoots: string[] = [];
  if (sessionCwd) projectRoots.push(sessionCwd);
  if (state.cwd && state.cwd !== sessionCwd) projectRoots.push(state.cwd);
  if (registry) {
    for (const ws of registry.list()) {
      if (ws.path) projectRoots.push(ws.path);
    }
  }
  const scopeEval = evaluateExecutionScope({
    scope,
    toolName: request.toolName ?? "",
    targetPath,
    projectRoots,
  });
  if (scopeEval.decision === "deny") {
    return "deny";
  }
  if (scopeEval.decision === "ask") {
    message = message || scopeEval.reason || message;
    return new Promise<any>((resolvePromise) => {
      const requestId = `${sessionId}:hook-permission:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
      state.pendingUiRequests.set(requestId, {
        kind: "permission",
        sessionId,
        permission: request,
        resolve: (value) => {
          if (value && typeof value === "object" && "decision" in value) resolvePromise(value.decision as any);
          else resolvePromise(value === true ? "allow" : "deny");
        },
      });
      emitPluginEvent("session/permission", { requestId, sessionId, title, hasMessage: Boolean(message), source: "hook", toolName: request.toolName, optionCount: 3 });
      emitRendererEvent("pi://permission", {
        requestId,
        sessionId,
        toolCallId: "",
        title,
        message,
        source: "hook",
        toolKind: request.toolName,
        rawInput: request.pattern ? { command: request.pattern, tool: request.toolName } : { tool: request.toolName },
        options: [
          { optionId: "allow", kind: "allow", title: "Allow" },
          { optionId: "allow_always", kind: "allow_always", title: request.pattern ? `Always Allow "${request.pattern}"` : "Always Allow" },
          { optionId: "deny", kind: "deny", title: "Deny" },
        ],
      });
    });
  }
  if (gated === "allow" && scope !== "ask") return "allow";
  if (gated === "ask" && !message) {
    message = `Permission required before running "${request.toolName}"`;
  }
  return new Promise<any>((resolvePromise) => {
    const requestId = `${sessionId}:hook-permission:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
    state.pendingUiRequests.set(requestId, {
      kind: "permission",
      sessionId,
      permission: request,
      resolve: (value) => {
        if (value && typeof value === "object" && "decision" in value) resolvePromise(value.decision as any);
        else resolvePromise(value === true ? "allow" : "deny");
      },
    });
    emitPluginEvent("session/permission", { requestId, sessionId, title, hasMessage: Boolean(message), source: "hook", toolName: request.toolName, optionCount: 3 });
    emitRendererEvent("pi://permission", {
      requestId,
      sessionId,
      toolCallId: "",
      title,
      message,
      source: "hook",
      toolKind: request.toolName,
      rawInput: request.pattern ? { command: request.pattern, tool: request.toolName } : { tool: request.toolName },
      options: [
        { optionId: "allow", kind: "allow", title: "Allow" },
        { optionId: "allow_always", kind: "allow_always", title: request.pattern ? `Always Allow "${request.pattern}"` : "Always Allow" },
        { optionId: "deny", kind: "deny", title: "Deny" },
      ],
    });
  });
}

export async function confirmGateAllows(): Promise<boolean | undefined> {
  if (getExecutionScope() === "full_access") return true;
  return undefined;
}

export {
  requestHookPermission,
};

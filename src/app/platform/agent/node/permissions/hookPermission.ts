/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { resolvePermissionAction } from "@app/authPermission";
import { evaluateWildcardPermission } from "./permissionRules";
import { agentPermissionBridge } from "./agentPermissionBridge";
import {
  evaluateExecutionScope,
  extractTargetPathFromToolRequest,
  extractTargetPathsFromToolRequest,
  getSessionExecutionScope,
} from "../tools/executionScope";
import { getAgentRuntimeConfig } from "../agent/agentRuntimeConfig";
import { evaluateRuntimeToolPolicy } from "../agent/agentRuntimePolicy";
import { isProtectedDataPath } from "@app/storage";
import { isToolReadonly } from "../tools/common/toolSafety";
import { clearBackgroundWaitingApproval, markBackgroundWaitingApproval } from "../sessions/backgroundRegistry";
type HookPermissionDecision = any;
type HookPermissionRequest = any;

import { type AgentHostState } from "../agent/stateShape";
import { createDefaultAgentHostState } from "../agent/defaultState";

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
  const runtimeCfg = getAgentRuntimeConfig();
  const sessionId =
    typeof request.sessionId === "string" && request.sessionId
      ? request.sessionId
      : state.session?.sessionId;
  if (!sessionId) return "deny";
  const scope = getSessionExecutionScope(sessionId);
  const sessionCwd =
    (typeof request.cwd === "string" && request.cwd ? request.cwd : undefined) ??
    (state.resolveSession?.(sessionId) as { cwd?: string } | null)?.cwd ??
    state.cwd;

  const projectRoots: string[] = [];
  if (sessionCwd) projectRoots.push(sessionCwd);
  if (state.cwd && state.cwd !== sessionCwd) projectRoots.push(state.cwd);
  const earlyRegistry = state.context?.get("workspaceRegistry") as
    | { list: () => ReadonlyArray<{ path: string }> }
    | undefined;
  if (earlyRegistry) {
    for (const ws of earlyRegistry.list()) {
      if (ws.path) projectRoots.push(ws.path);
    }
  }

  const targetPath = extractTargetPathFromToolRequest(request);
  const targetPaths = extractTargetPathsFromToolRequest(request);
  const allTargets = [targetPath, ...targetPaths].filter((p): p is string => Boolean(p));
  if (allTargets.some((p) => isProtectedDataPath(p))) {
    return "deny";
  }

  const runtimeInput =
    request.input && typeof request.input === "object" && !Array.isArray(request.input)
      ? request.input
      : request;
  const runtimePolicy = evaluateRuntimeToolPolicy(request.toolName ?? "", runtimeInput, runtimeCfg, projectRoots);
  if (runtimePolicy.action === "deny") {
    return "deny";
  }
  if ((scope === "full_access" || runtimeCfg.runMode === "full_access") && !request.forceConfirm) {
    return "allow";
  }

  let currentMode: string | undefined;
  try { currentMode = await agentPermissionBridge.readMode(); } catch { currentMode = undefined; }
   
  const applyMode = (decision: "allow" | "deny" | "ask" | undefined): "allow" | "deny" | "ask" | undefined =>
    decision === "allow" ? modeGate(currentMode, request.toolName, "allow") : decision;
  const sessionDecision = applyMode(
    evaluateWildcardPermission(state.hookPermissionSessionRules.get(sessionId) ?? [], request.toolName, request.pattern)?.action ??
      resolvePermissionAction(state.hookPermissionSessionRules.get(sessionId) ?? [], request.toolName, request.pattern),
  );
  if (sessionDecision === "deny") return "deny";
  if (sessionDecision === "allow" && !request.forceConfirm) return "allow";
  const persistentRules = await agentPermissionBridge.readRules();
  const persistentDecision = sessionDecision === "ask"
    ? undefined
    : applyMode(
        evaluateWildcardPermission(persistentRules, request.toolName, request.pattern)?.action ??
          resolvePermissionAction(persistentRules, request.toolName, request.pattern),
      );
  if (persistentDecision === "deny") return "deny";
  if (persistentDecision === "allow" && !request.forceConfirm) return "allow";
  const explicitAsk = sessionDecision === "ask" || persistentDecision === "ask";
   
  const gated = modeGate(currentMode, request.toolName, undefined);
  const scopeEval = evaluateExecutionScope({
    scope,
    toolName: request.toolName ?? "",
    targetPath,
    targetPaths,
    projectRoots,
  });
  if (scopeEval.decision === "deny") {
    return "deny";
  }
  if (scopeEval.decision === "pass" && runtimePolicy.action === "allow" && !explicitAsk && gated !== "ask") {
    return "allow";
  }
  if (scopeEval.decision === "ask" || runtimePolicy.action === "ask") {
    message = message || (runtimePolicy.action === "ask" ? runtimePolicy.reason : scopeEval.reason) || message;
    return new Promise<any>((resolvePromise) => {
      const requestId = `${sessionId}:hook-permission:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
      state.pendingUiRequests.set(requestId, {
        kind: "permission",
        sessionId,
        permission: request,
        resolve: (value) => {
          clearBackgroundWaitingApproval(sessionId);
          if (value && typeof value === "object" && "decision" in value) resolvePromise(value.decision as any);
          else resolvePromise(value === true ? "allow" : "deny");
        },
      });
      markBackgroundWaitingApproval(sessionId);
      emitPluginEvent("session/permission", { requestId, sessionId, title, hasMessage: Boolean(message), source: "hook", toolName: request.toolName, optionCount: 3 });
      emitRendererEvent("pi://permission", {
        requestId,
        sessionId,
        toolCallId: typeof request.toolCallId === "string" ? request.toolCallId : "",
        title,
        message,
        source: "hook",
        toolKind: request.toolName,
        rawInput: request.pattern ? { command: request.pattern, tool: request.toolName } : { tool: request.toolName },
        options: [
          { optionId: "allow", kind: "allow", title: "Allow" },
          { optionId: "allow_session", kind: "allow_session", title: "Allow in this session" },
          { optionId: "allow_always", kind: "allow_always", title: request.pattern ? `Always Allow "${request.pattern}"` : "Always Allow" },
          { optionId: "deny", kind: "deny", title: "Deny" },
        ],
      });
    });
  }
  if (!explicitAsk && gated === "allow" && scope !== "ask") return "allow";
  if ((explicitAsk || gated === "ask") && !message) {
    message = `Permission required before running "${request.toolName}"`;
  }
  return new Promise<any>((resolvePromise) => {
    const requestId = `${sessionId}:hook-permission:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
    state.pendingUiRequests.set(requestId, {
      kind: "permission",
      sessionId,
      permission: request,
      resolve: (value) => {
        clearBackgroundWaitingApproval(sessionId);
        if (value && typeof value === "object" && "decision" in value) resolvePromise(value.decision as any);
        else resolvePromise(value === true ? "allow" : "deny");
      },
    });
    markBackgroundWaitingApproval(sessionId);
    emitPluginEvent("session/permission", { requestId, sessionId, title, hasMessage: Boolean(message), source: "hook", toolName: request.toolName, optionCount: 3 });
    emitRendererEvent("pi://permission", {
      requestId,
      sessionId,
      toolCallId: typeof request.toolCallId === "string" ? request.toolCallId : "",
      title,
      message,
      source: "hook",
      toolKind: request.toolName,
      rawInput: request.pattern ? { command: request.pattern, tool: request.toolName } : { tool: request.toolName },
      options: [
        { optionId: "allow", kind: "allow", title: "Allow" },
        { optionId: "allow_session", kind: "allow_session", title: "Allow in this session" },
        { optionId: "allow_always", kind: "allow_always", title: request.pattern ? `Always Allow "${request.pattern}"` : "Always Allow" },
        { optionId: "deny", kind: "deny", title: "Deny" },
      ],
    });
  });
}

export async function confirmGateAllows(sessionId?: string): Promise<boolean | undefined> {
  if (getSessionExecutionScope(sessionId) === "full_access") return true;
  return undefined;
}

export async function requestInteractiveQuestions(opts: {
  sessionId?: string;
  toolCallId?: string;
  title?: string;
  questions: Array<{
    id: string;
    question: string;
    header?: string;
    options?: Array<{ label: string; description?: string } | string>;
    multiSelect?: boolean;
  }>;
}): Promise<{
  cancelled: boolean;
  answers: Record<string, string | string[]>;
  annotations?: Record<string, { preview?: string; notes?: string }>;
}> {
  const sessionId = opts.sessionId || state.session?.sessionId || "default";
  const requestId = `${sessionId}:ask-questions:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
  return new Promise((resolvePromise) => {
    state.pendingUiRequests.set(requestId, {
      kind: "question",
      sessionId,
      resolve: (value) => {
        if (!value || typeof value !== "object") {
          resolvePromise({ cancelled: true, answers: {} });
          return;
        }
        const rec = value as {
          answers?: Record<string, string | string[]>;
          annotations?: Record<string, { preview?: string; notes?: string }>;
        };
        resolvePromise({
          cancelled: false,
          answers: rec.answers ?? {},
          ...(rec.annotations ? { annotations: rec.annotations } : {}),
        });
      },
    });
    emitPluginEvent("session/question", {
      requestId,
      sessionId,
      title: opts.title ?? "Questions from assistant",
      questionCount: opts.questions.length,
    });
    emitRendererEvent("pi://question", {
      requestId,
      sessionId,
      toolCallId: opts.toolCallId ?? "",
      title: opts.title ?? "Clarification required",
      questions: opts.questions,
    });
  });
}

export {
  requestHookPermission,
};

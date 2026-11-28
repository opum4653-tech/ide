 




















import { resolvePermissionAction } from "@ninide/auth-permission";
import { agentPermissionBridge } from "../agent-permission-bridge";
import {
  evaluateExecutionScope,
  extractTargetPathFromToolRequest,
  getExecutionScope,
} from "../execution-scope";
type HookPermissionDecision = any;
type HookPermissionRequest = any;

 
 
 
import { type AgentHostState } from "./_state-shape";
import { createDefaultAgentHostState } from "./_default-state";

 









const READONLY_TOOL_RE = /(^|[_:.])(read|glob|grep|search|list|find|snapshot|describe|status|info|usage|history|preview|query|fetch|export)([_:.]|$)/i;

function modeGate(
  mode: string | undefined,
  toolName: string,
  ruleDecision: "allow" | "deny" | "ask" | undefined,
): "allow" | "deny" | "ask" | undefined {
  if (mode === "bypassPermissions") {
     
    return ruleDecision === "deny" ? "deny" : "allow";
  }
  if (mode === "plan" && !READONLY_TOOL_RE.test(toolName)) {
     
    return "ask";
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
  const sessionId = state.session?.sessionId;
  if (!sessionId) return "deny";
   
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
  const scope = getExecutionScope();
  const targetPath = extractTargetPathFromToolRequest(request);
  const registry = state.context?.get("workspaceRegistry") as
    | { list: () => ReadonlyArray<{ path: string }> }
    | undefined;
  const projectRoots: string[] = [];
  if (state.cwd) projectRoots.push(state.cwd);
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
        requestId, sessionId, toolCallId: "", title, message, source: "hook", toolKind: request.toolName,
        options: [
          { optionId: "allow", kind: "allow", title: "Allow Once" },
          { optionId: "allow_always", kind: "allow_always", title: "Always Allow" },
          { optionId: "deny", kind: "deny", title: "Deny" },
        ],
      });
    });
  }
  if (gated === "allow") return "allow";
  if (gated === "ask" && !message) {
    message = `计划模式限制：工具「${request.toolName}」需要确认`;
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
      requestId, sessionId, toolCallId: "", title, message, source: "hook", toolKind: request.toolName,
      options: [
        { optionId: "allow", kind: "allow", title: message || title },
        { optionId: "allow_always", kind: "allow_always", title: "始终允许此 Hook" },
        { optionId: "deny", kind: "deny", title: "拒绝" },
      ],
    });
  });
}

 








export async function confirmGateAllows(): Promise<boolean | undefined> {
  let mode: string | undefined;
  try { mode = await agentPermissionBridge.readMode(); } catch { return undefined; }
  if (mode === "bypassPermissions") return true;
  return undefined;
}

export {
  requestHookPermission,
};

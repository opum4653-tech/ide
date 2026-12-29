/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import {
  decodeHookOutput,
  matchesHookMatcher,
  mergeHookOutputs,
  type HookDialect,
  type HookOutput,
  type HookPoint,
} from "@app/pluginHost";
import {
  extractTargetPathFromToolRequest,
  getSessionExecutionScope,
} from "./executionScope";
import { getAgentRuntimeConfig } from "../agent/agentRuntimeConfig";
import { evaluateRuntimeToolPolicy } from "../agent/agentRuntimePolicy";
import { enforceEnterpriseMcpPolicy } from "../agent/billingPolicy";
import { analyzeShellCommandAst } from "./guard/security/shellAstGuard";
import { isToolReadonly } from "./common/toolSafety";
import {
  hookRecord,
  type HookRuntimeConfig,
} from "./hookConfig";
import {
  DefaultHookShellRunner,
  defaultHookShellRunner,
  disposeActiveHookProcesses,
  drainActiveHookProcesses,
  runHookCommand,
  type HookShellRunRequest,
  type HookShellRunResult,
  type HookShellRunner,
} from "./hookShell";

export {
  discoverHookConfigs,
  hookConfigDiagnostics,
  hookConfigSummary,
  listRegisteredHookConfigs,
  registerHookConfig,
  type HookRuntimeConfig,
  type HookRuntimeRegistration,
} from "./hookConfig";
export {
  DefaultHookShellRunner,
  disposeActiveHookProcesses,
  drainActiveHookProcesses,
  type HookShellRunRequest,
  type HookShellRunResult,
  type HookShellRunner,
} from "./hookShell";

export interface HookRuntimeEvent {
  type: string;
  payload: unknown;
}

export type HookRuntimeEmitter = (type: string, payload: unknown) => void;

export type HookPermissionDecision = "allow" | "allow_session" | "deny" | "allow_always";

export interface HookPermissionRequest {
  toolName: string;
  toolCallId?: string;
  pattern?: string;
  sessionId?: string;
  cwd?: string;
  input?: Record<string, unknown>;
}

export interface HookRuntimeOptions {
  confirm?: (title: string, message: string, request?: HookPermissionRequest) => Promise<HookPermissionDecision | boolean>;
  shellRunner?: HookShellRunner;
  resolveShellRunner?: () => HookShellRunner | undefined;
}

interface HookExecutionContext {
  cwd: string;
  signal: AbortSignal | undefined;
  sessionId?: string;
  transcriptPath?: string;
}

export interface HookInvocationContext {
  cwd: string;
  signal?: AbortSignal;
  sessionId?: string;
  transcriptPath?: string;
}

function hookEventName(point: HookPoint): string {
  switch (point) {
    case "prompt/submit": return "UserPromptSubmit";
    case "tool/start": return "PreToolUse";
    case "tool/end": return "PostToolUse";
    case "session/start": return "SessionStart";
    case "session/end": return "SessionEnd";
    case "agent/start": return "SubagentStart";
    case "agent/end": return "SubagentStop";
    case "turn/end": return "Stop";
    default: return point;
  }
}

function hookPayload(config: HookRuntimeConfig, point: HookPoint, query: string, payload: unknown, context: HookExecutionContext): unknown {
  if (config.dialect === "app") return payload;
  const source: Record<string, unknown> = { ...(hookRecord(payload) ?? {}), ...(context.sessionId ? { sessionId: context.sessionId } : {}) };
  const eventName = hookEventName(point);
  const sessionId = typeof source.sessionId === "string" ? source.sessionId : "";
  const base = {
    session_id: sessionId,
    transcript_path: context.transcriptPath ?? "",
    cwd: context.cwd,
    hook_event_name: eventName,
    ...(config.dialect === "codex" ? { model: config.model ?? "", permission_mode: "default" } : {}),
  };
  if (point === "prompt/submit") return { ...base, prompt: typeof source.prompt === "string" ? source.prompt : "" };
  if (point === "tool/start" || point === "tool/end") {
    const input = hookRecord(source.input) ?? {};
    const result = point === "tool/end" ? { tool_response: typeof source.content === "string" ? source.content : JSON.stringify(source.content ?? "") } : {};
    return { ...base, ...(config.dialect === "codex" ? { turn_id: String(source.turnIndex ?? 0), tool_input: { command: typeof input.command === "string" ? input.command : "" } } : { tool_input: input }), tool_name: query, tool_use_id: typeof source.toolCallId === "string" ? source.toolCallId : "", ...result };
  }
  if (point === "agent/start" || point === "agent/end") {
    const agentId = typeof source.agentId === "string" ? source.agentId : typeof source.agent_id === "string" ? source.agent_id : "";
    const agentType = typeof source.agentType === "string" ? source.agentType : typeof source.agent_type === "string" ? source.agent_type : "general-purpose";
    return {
      ...base,
      agent_id: agentId,
      agent_type: agentType,
      ...(point === "agent/end" ? { stop_hook_active: false, ...(typeof source.stopReason === "string" ? { stop_reason: source.stopReason } : {}) } : {}),
    };
  }
  return { ...base, ...(config.dialect === "codex" ? { turn_id: String(source.turnIndex ?? 0) } : {}) };
}

function summarizeStderr(stderr: string, maxChars: number): string | undefined {
  const value = stderr.trim();
  if (!value) return undefined;
  return value.length <= maxChars ? value : `${value.slice(0, Math.max(0, maxChars - 1))}…`;
}

function hasMatchingDialect(configs: readonly HookRuntimeConfig[], point: HookPoint, query: string, dialect: HookDialect): boolean {
  return configs.some((config) => config.dialect === dialect && (config.config.events[point] ?? []).some((group) => matchesHookMatcher(group, query, dialect)));
}

async function runPoint(configs: readonly HookRuntimeConfig[], point: HookPoint, query: string, payload: unknown, context: HookExecutionContext, emit: HookRuntimeEmitter, shellRunner: HookShellRunner): Promise<ReturnType<typeof mergeHookOutputs>> {
  const outputs: HookOutput[] = [];
  for (const config of configs) {
    for (const group of config.config.events[point] ?? []) {
      if (!matchesHookMatcher(group, query, config.dialect)) continue;
      for (const hook of group.hooks) {
        const handlerId = `app:${config.packageName}:${point}:${Date.now().toString(36)}:${outputs.length}`;
        emit("hook/invoked", { handlerId, point, dialect: config.dialect, packageName: config.packageName, ...(group.matcher ? { matcher: group.matcher } : {}) });
        const startedAt = Date.now();
        const dialectPayload = hookPayload(config, point, query, payload, context);
        const result = await runHookCommand(shellRunner, hook.command, dialectPayload, {
          cwd: context.cwd,
          signal: context.signal,
          timeoutMs: hook.timeoutSec ? hook.timeoutSec * 1000 : config.defaultTimeoutMs,
          trailingNewline: config.dialect !== "codex",
          env: {
            APP_PLUGIN_ROOT: config.packageRoot,
            APP_PROJECT_DIR: context.cwd,
            CLAUDE_PLUGIN_ROOT: config.packageRoot,
            CLAUDE_PROJECT_DIR: context.cwd,
          },
        });
        const output = decodeHookOutput(result.exitCode, result.stdout, result.stderr, config.dialect === "app" ? undefined : hookEventName(point), { strictDialect: config.dialect !== "app" });
        if (config.dialect !== "app") {
          delete output.updatedInput;
          delete output.systemMessage;
        }
        if (config.dialect === "codex" && output.exitCode === 0 && output.additionalContext === undefined && output.stdout.length > 0 && !output.stdout.startsWith("{")) {
          output.additionalContext = output.stdout;
        }
        outputs.push(output);
        emit("hook/result", {
          handlerId,
          point,
          dialect: config.dialect,
          packageName: config.packageName,
          decision: output.decision ?? (output.exitCode === 2 ? "deny" : "pass"),
          durationMs: Date.now() - startedAt,
          ...(output.exitCode === undefined ? {} : { exitCode: output.exitCode }),
          ...(summarizeStderr(output.stderr, config.stderrSummaryMaxChars) ? { stderrSummary: summarizeStderr(output.stderr, config.stderrSummaryMaxChars) } : {}),
          stdout: output.stdout,
          ...(context.sessionId ? { sessionId: context.sessionId } : {}),
        });
      }
    }
  }
  return mergeHookOutputs(outputs);
}

export function runHookPoint(
  configs: readonly HookRuntimeConfig[],
  point: HookPoint,
  query: string,
  payload: unknown,
  context: HookInvocationContext,
  emit: HookRuntimeEmitter,
  shellRunner: HookShellRunner = defaultHookShellRunner,
): Promise<ReturnType<typeof mergeHookOutputs>> {
  const executionContext: HookExecutionContext = {
    cwd: context.cwd,
    signal: context.signal,
    ...(context.sessionId ? { sessionId: context.sessionId } : {}),
    ...(context.transcriptPath ? { transcriptPath: context.transcriptPath } : {}),
  };
  return runPoint(configs, point, query, payload, executionContext, emit, shellRunner);
}

export function createNinsorHooksExtension(getConfigs: () => readonly HookRuntimeConfig[], emit: HookRuntimeEmitter, options: HookRuntimeOptions = {}): ExtensionFactory {
  return (ninsorAgent) => {
    const shellRunner = () => options.resolveShellRunner?.() ?? options.shellRunner ?? defaultHookShellRunner;
    const pendingSessionContext = new Map<string, string>();
    const steeredStopSessions = new Set<string>();
    const executionContext = (context: { cwd: string; signal: AbortSignal | undefined; sessionManager?: { getSessionId?: () => string; getSessionFile?: () => string | undefined } }): HookExecutionContext => ({ cwd: context.cwd, signal: context.signal, sessionId: context.sessionManager?.getSessionId?.(), transcriptPath: context.sessionManager?.getSessionFile?.() });
    const reportOutcome = (point: HookPoint, outcome: Awaited<ReturnType<typeof runPoint>>, sessionId?: string): void => {
      for (const systemMessage of outcome.systemMessages) emit("hook/system-message", { point, systemMessage, ...(sessionId ? { sessionId } : {}) });
      if (outcome.stop || outcome.stopReason) emit("hook/stop", { point, stop: outcome.stop, ...(outcome.stopReason ? { stopReason: outcome.stopReason } : {}), ...(sessionId ? { sessionId } : {}) });
    };
    const run = async (point: HookPoint, query: string, payload: unknown, context: { cwd: string; signal: AbortSignal | undefined; sessionManager?: { getSessionId?: () => string; getSessionFile?: () => string | undefined } }) => {
      const outcome = await runPoint(getConfigs(), point, query, payload, executionContext(context), emit, shellRunner());
      reportOutcome(point, outcome, executionContext(context).sessionId);
      return outcome;
    };
    const sessionContextKey = (context: { cwd: string; sessionManager?: { getSessionId?: () => string } }): string => context.sessionManager?.getSessionId?.() ?? context.cwd;
    const steerStop = (outcome: Awaited<ReturnType<typeof runPoint>>, context: { cwd: string; sessionManager?: { getSessionId?: () => string } }): void => {
      const key = sessionContextKey(context);
      if (outcome.decision !== "deny") {
        steeredStopSessions.delete(key);
        return;
      }
      if (!hasMatchingDialect(getConfigs(), "turn/end", "", "claude-code") && !hasMatchingDialect(getConfigs(), "turn/end", "", "codex")) return;
      if (steeredStopSessions.has(key)) {
        emit("hook/stop-steer-skipped", { point: "turn/end", reason: "stop hook already steered this session", ...(context.sessionManager?.getSessionId?.() ? { sessionId: context.sessionManager.getSessionId() } : {}) });
        return;
      }
      const text = outcome.reason ?? "continue: blocked by Stop hook";
      steeredStopSessions.add(key);
      ninsorAgent.sendUserMessage(text, { deliverAs: "steer" });
      emit("hook/stop-steered", { point: "turn/end", reason: text, ...(context.sessionManager?.getSessionId?.() ? { sessionId: context.sessionManager.getSessionId() } : {}) });
    };
    ninsorAgent.on("before_agent_start", async (event, context) => {
      const isUserStart = !("messageType" in event) || event.messageType === "user";
      const promptText = isUserStart && "prompt" in event && typeof event.prompt === "string" ? event.prompt : "";
      const outcome = isUserStart
        ? await runPoint(getConfigs(), "prompt/submit", promptText, event, executionContext(context), emit, shellRunner())
        : { decision: "allow" as const, additionalContext: [], systemMessages: [], stop: false };
      if (isUserStart) {
        reportOutcome("prompt/submit", outcome, executionContext(context).sessionId);
      }
      const key = sessionContextKey(context);
      const startupContext = pendingSessionContext.get(key);
      pendingSessionContext.delete(key);
      if (outcome.additionalContext.length === 0 && !startupContext) return undefined;
      const contextText = [startupContext, ...outcome.additionalContext].filter((value): value is string => Boolean(value)).join("\n\n");
      emit("hook/context", { point: "prompt/submit", context: contextText, source: "additionalContext" });
      return { systemPrompt: `${event.systemPrompt}\n\n<app-hook-context>\n${contextText}\n</app-hook-context>` };
    });
    ninsorAgent.on("session_start", async (event, context) => {
      const outcome = await run("session/start", "", event, context);
      if (outcome.additionalContext.length) pendingSessionContext.set(sessionContextKey(context), outcome.additionalContext.join("\n\n"));
    });
    ninsorAgent.on("session_shutdown", async (event, context) => {
      const key = sessionContextKey(context);
      pendingSessionContext.delete(key);
      steeredStopSessions.delete(key);
      await run("session/end", "", event, context);
    });
    ninsorAgent.on("agent_start", async (event, context) => { await run("agent/start", "", event, context); });
    ninsorAgent.on("agent_end", async (event, context) => { await run("agent/end", "", event, context); });
    ninsorAgent.on("turn_start", async (event, context) => { await run("turn/start", String(event.turnIndex), event, context); });
    ninsorAgent.on("turn_end", async (event, context) => {
      const outcome = await run("turn/end", String(event.turnIndex), event, context);
      steerStop(outcome, context);
    });
    ninsorAgent.on("tool_result", async (event, context) => {
      const outcome = await run("tool/end", event.toolName, event, context);
      const configs = getConfigs();
      const hookBlocked = outcome.decision === "deny" && hasMatchingDialect(configs, "tool/end", event.toolName, "app")
        || outcome.decision === "deny" && (hasMatchingDialect(configs, "tool/end", event.toolName, "claude-code") || hasMatchingDialect(configs, "tool/end", event.toolName, "codex"));
      if (outcome.additionalContext.length === 0 && outcome.systemMessages.length === 0 && !hookBlocked) return undefined;
      const additions = [
        ...outcome.additionalContext,
        ...outcome.systemMessages.map((message) => `<app-hook-system-message>\n${message}\n</app-hook-system-message>`),
        ...(hookBlocked && outcome.reason ? [`<app-hook-block>\n${outcome.reason}\n</app-hook-block>`] : []),
      ].map((text) => ({ type: "text" as const, text: `<app-hook-context>\n${text}\n</app-hook-context>` }));
      return { content: [...event.content, ...additions], ...(hookBlocked ? { isError: true } : {}) };
    });
    ninsorAgent.on("tool_call", async (event, context) => {
      const toolCallId =
        typeof (event as { toolCallId?: unknown }).toolCallId === "string"
          ? (event as { toolCallId: string }).toolCallId
          : undefined;
      const outcome = await runPoint(getConfigs(), "tool/start", event.toolName, event, executionContext(context), emit, shellRunner());
      reportOutcome("tool/start", outcome, executionContext(context).sessionId);
      const configs = getConfigs();
      const appMatch = hasMatchingDialect(configs, "tool/start", event.toolName, "app");
      const claudeMatch = hasMatchingDialect(configs, "tool/start", event.toolName, "claude-code");
      if (outcome.updatedInput && appMatch) Object.assign(event.input, outcome.updatedInput);
      if (outcome.decision === "deny" || (outcome.stop && appMatch)) return { block: true, terminate: outcome.stop && appMatch, reason: outcome.reason ?? outcome.stopReason ?? `blocked by hook for ${event.toolName}` };
      if (outcome.decision === "ask" && (appMatch || claudeMatch)) {
        const message = outcome.reason ?? `A hook requests permission to run ${event.toolName}`;
        emit("hook/permission-request", { point: "tool/start", toolName: event.toolName, message });
        const ctxInfo = executionContext(context);
        const command = event.input && typeof event.input === "object" && "command" in event.input && typeof event.input.command === "string" ? event.input.command : undefined;
        const decision = options.confirm && context.hasUI
          ? await options.confirm("Hook permission", message, {
              toolName: event.toolName,
              ...(toolCallId ? { toolCallId } : {}),
              ...(ctxInfo.sessionId ? { sessionId: ctxInfo.sessionId } : {}),
              ...(ctxInfo.cwd ? { cwd: ctxInfo.cwd } : {}),
              ...(command ? { pattern: command } : {}),
            })
          : "deny";
        const normalizedDecision: HookPermissionDecision = decision === true ? "allow" : decision === false || decision === undefined ? "deny" : decision;
        emit("hook/permission-resolved", { point: "tool/start", toolName: event.toolName, decision: normalizedDecision, approved: normalizedDecision !== "deny" });
        if (normalizedDecision === "deny") return { block: true, reason: message };
        return undefined;
      }

      const runtimeCfg = getAgentRuntimeConfig();
      const ctxInfo = executionContext(context);
      const inputObj = event.input && typeof event.input === "object" ? (event.input as Record<string, unknown>) : undefined;
      const command = inputObj && typeof inputObj.command === "string" ? inputObj.command : undefined;
      const targetPath = extractTargetPathFromToolRequest({
        ...(ctxInfo.cwd ? { cwd: ctxInfo.cwd } : {}),
        input: inputObj,
      });
      const projectRoots = ctxInfo.cwd ? [ctxInfo.cwd] : [];
      if (event.toolName.startsWith("mcp__") || event.toolName.startsWith("mcp_") || event.toolName.includes(":")) {
        try {
          await enforceEnterpriseMcpPolicy(event.toolName);
        } catch (err) {
          return { block: true, reason: err instanceof Error ? err.message : String(err) };
        }
      }
      const fullAccessActive =
        runtimeCfg.runMode === "full_access" ||
        getSessionExecutionScope(ctxInfo.sessionId) === "full_access";
      if (command) {
        const astVerdict = await analyzeShellCommandAst(command, ctxInfo.cwd);
        if (astVerdict.level === "block") {
          return {
            block: true,
            reason: `PolicyRail AST Security Guard blocked command:\n- ${astVerdict.reasons.join("\n- ")}`,
          };
        }
        if (astVerdict.level === "confirm" && !fullAccessActive) {
          if (!options.confirm || !context.hasUI) {
            return {
              block: true,
              reason: `Command requires confirmation (${astVerdict.reasons.join("; ")}) but interactive confirmation UI is unavailable`,
            };
          }
          const astDecision = await options.confirm(
            "Security confirmation required",
            `${astVerdict.reasons.join("; ")}\n\nCommand: ${command}`,
            {
              toolName: event.toolName,
              ...(toolCallId ? { toolCallId } : {}),
              ...(ctxInfo.sessionId ? { sessionId: ctxInfo.sessionId } : {}),
              ...(ctxInfo.cwd ? { cwd: ctxInfo.cwd } : {}),
              pattern: command,
              ...(inputObj ? { input: inputObj } : {}),
            },
          );
          const normalizedAst = astDecision === true ? "allow" : astDecision === false || astDecision === undefined ? "deny" : astDecision;
          if (normalizedAst === "deny") {
            return {
              block: true,
              reason: `User denied permission for ${event.toolName}. Do not retry the exact same action automatically.`,
            };
          }
        }
      }
      const policy = evaluateRuntimeToolPolicy(event.toolName, inputObj, runtimeCfg, projectRoots);

      if (policy.action === "deny") {
        return { block: true, reason: policy.reason };
      }

      if (!fullAccessActive && (policy.action === "ask" || (getSessionExecutionScope(ctxInfo.sessionId) === "ask" && policy.action !== "allow"))) {
        const needsPermission = policy.action === "ask" || !isToolReadonly(event.toolName) || Boolean(targetPath);
        if (needsPermission) {
          if (!options.confirm || !context.hasUI) {
            return { block: true, reason: policy.reason || `Permission required for ${event.toolName} but interactive confirmation UI is unavailable` };
          }
          const detail =
            policy.reason && policy.action === "ask"
              ? `${policy.reason} (${command ?? targetPath ?? event.toolName})`
              : command
                ? `Run command: ${command}`
                : targetPath
                  ? `${event.toolName}: ${targetPath}`
                  : `Run tool: ${event.toolName}`;
          const decision = await options.confirm("Permission required", detail, {
            toolName: event.toolName,
            ...(toolCallId ? { toolCallId } : {}),
            ...(ctxInfo.sessionId ? { sessionId: ctxInfo.sessionId } : {}),
            ...(ctxInfo.cwd ? { cwd: ctxInfo.cwd } : {}),
            ...(command ? { pattern: command } : targetPath ? { pattern: targetPath } : {}),
            ...(inputObj ? { input: inputObj } : {}),
          });
          const normalizedDecision: HookPermissionDecision =
            decision === true ? "allow" : decision === false || decision === undefined ? "deny" : decision;
          if (normalizedDecision === "deny") {
            return {
              block: true,
              reason: `User denied permission for ${event.toolName}. Do not retry the exact same action automatically; explain what was blocked and wait for user instructions.`,
            };
          }
        }
      }
      return undefined;
    });
  };
}

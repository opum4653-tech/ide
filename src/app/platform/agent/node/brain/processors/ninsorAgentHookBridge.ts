/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getBrainStorage, type BrainStorageBundle } from "../runtimeStore";
import { SignalLane } from "../signals/signalLane";
import { beginTrace, beginTraceSpan, endTrace, getActiveTrace, resolveTraceContext } from "../observability/trace";
import {
  createSignalDrainProcessor,
  createTrailingAssistantGuardProcessor,
} from "./builtinProcessors";
import { ProcessorRunner } from "./processorRunner";
import type { BrainProcessor, ProcessorContext } from "./processorTypes";
import { TripWireRetryTracker } from "./tripWire";
import { runDeclarativeHooks, type DeclarativeHookOutcome } from "../../../../../code/electronMain/host/permissions/declarativeHooks";
import { getAgentHostDeps } from "../../../common/contracts/hostDeps";
import { recordBrainEvent } from "../observability/spanTracer";

/** Hook failures are logged and skipped: one bad hook must never break the turn. */
async function safeHook<T>(label: string, sessionId: string, fn?: () => Promise<T> | T): Promise<T | undefined> {
  if (!fn) return undefined;
  try {
    return await fn();
  } catch (err) {
    recordBrainEvent("error", `Brain hook failed and was skipped: ${label}`, {
      sessionId,
      data: { error: err instanceof Error ? err.message : String(err) },
    });
    return undefined;
  }
}

function safeHookSync(label: string, sessionId: string, fn?: () => void): void {
  if (!fn) return;
  try {
    fn();
  } catch (err) {
    recordBrainEvent("error", `Brain hook failed and was skipped: ${label}`, {
      sessionId,
      data: { error: err instanceof Error ? err.message : String(err) },
    });
  }
}

export interface BrainRuntimeHooks {
  onBuildPrompt?: (ctx: {
    sessionId: string;
    cwd: string;
    prompt: string;
    systemPrompt: string;
    rawEvent: unknown;
    rawCtx: unknown;
  }) => Promise<{ systemPrompt?: string; message?: { customType: string; content: string; display: boolean } } | void> | { systemPrompt?: string; message?: { customType: string; content: string; display: boolean } } | void;
  onBeforeAgentStart?: (ctx: {
    sessionId: string;
    threadId: string;
    cwd: string;
    prompt: string;
    systemPrompt: string;
  }) => Promise<{ systemPrompt?: string } | void> | { systemPrompt?: string } | void;
  onContextMessages?: (ctx: { sessionId: string; messages: readonly AgentMessage[] }) => void;
  onToolExecutionEnd?: (ctx: {
    sessionId: string;
    toolName: string;
    args: unknown;
    result: unknown;
    isError: boolean;
  }) => void;
  onHookExecuted?: (ctx: {
    sessionId: string;
    eventType: string;
    toolName?: string;
    allowed: boolean;
    reason?: string;
  }) => void;
  onAgentSettled?: (ctx: {
    sessionId: string;
    threadId: string;
    cwd: string;
    lastAssistantText: string;
    messages: AgentMessage[];
    triggerFollowUp: (prompt: string) => Promise<void>;
  }) => Promise<void> | void;
  onSessionFork?: (ctx: {
    sessionId: string;
    parentEntryId?: string;
  }) => Promise<void> | void;
}

export interface BrainPipelineHandle {
  readonly runner: ProcessorRunner;
  getSignalLane: () => Promise<SignalLane>;
  registerProcessor: (processor: BrainProcessor) => () => void;
  setHooks: (hooks: BrainRuntimeHooks) => void;
}

function resolveSessionId(ctx: unknown): string {
  const rec = ctx as { sessionManager?: { getSessionId?: () => string }; sessionId?: string } | undefined;
  return rec?.sessionManager?.getSessionId?.() ?? rec?.sessionId ?? "default";
}

function resolveCwd(ctx: unknown, fallback: string): string {
  const rec = ctx as { cwd?: string } | undefined;
  return rec?.cwd && typeof rec.cwd === "string" ? rec.cwd : fallback;
}

function hasFailedOrAbortedTail(messages: readonly AgentMessage[]): boolean {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i] as { role?: unknown; stopReason?: unknown } | undefined;
    if (msg?.role !== "assistant") continue;
    return msg.stopReason === "error" || msg.stopReason === "aborted";
  }
  return false;
}

function extractTextFromMessages(messages: readonly AgentMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i] as { role?: unknown; content?: unknown } | undefined;
    if (msg?.role !== "assistant") continue;
    if (typeof msg.content === "string") return msg.content;
    if (!Array.isArray(msg.content)) continue;
    const text = msg.content
      .filter((p): p is { type: "text"; text: string } => Boolean(p && typeof p === "object" && (p as { type?: unknown }).type === "text" && typeof (p as { text?: unknown }).text === "string"))
      .map((p) => p.text)
      .join("");
    if (text.trim()) return text;
  }
  return "";
}

export function createBrainPipeline(options?: {
  storage?: BrainStorageBundle;
  maxTripWireRetries?: number;
  dispatchFollowUp?: (sessionId: string, text: string) => Promise<void>;
}): BrainPipelineHandle {
  const runner = new ProcessorRunner([
    createSignalDrainProcessor(),
    createTrailingAssistantGuardProcessor(),
  ]);
  const retryTracker = new TripWireRetryTracker(options?.maxTripWireRetries ?? 2);
  let hooks: BrainRuntimeHooks = {};
  let signalLanePromise: Promise<SignalLane> | null = null;

  const getSignalLane = async (): Promise<SignalLane> => {
    if (options?.storage) return new SignalLane(options.storage.signals);
    if (!signalLanePromise) {
      signalLanePromise = getBrainStorage().then((bundle) => new SignalLane(bundle.signals));
    }
    return signalLanePromise;
  };

  const sessionStates = new Map<
    string,
    {
      runId: string;
      stepIndex: number;
      state: Record<string, unknown>;
      messages: AgentMessage[];
      pendingRetryReason?: string;
      /** Open `brain.turn` span for the current turn, if tracing is on. */
      turnSpan?: ReturnType<typeof beginTraceSpan>;
    }
  >();

  const ensureSessionState = (sessionId: string) => {
    let entry = sessionStates.get(sessionId);
    if (!entry) {
      entry = { runId: randomUUID(), stepIndex: 0, state: {}, messages: [] };
      sessionStates.set(sessionId, entry);
    }
    return entry;
  };

  return {
    runner,
    getSignalLane,
    registerProcessor: (processor) => runner.register(processor),
    setHooks: (nextHooks) => {
      hooks = { ...hooks, ...nextHooks };
    },
    attach(ninsorAgent: ExtensionAPI, baseCwd: string): void {
      attachBrainPipelineToPi(ninsorAgent, baseCwd, {
        runner,
        retryTracker,
        getSignalLane,
        ensureSessionState,
        deleteSessionState: (sessionId) => sessionStates.delete(sessionId),
        getHooks: () => hooks,
        dispatchFollowUp: options?.dispatchFollowUp,
      });
    },
  } as BrainPipelineHandle & { attach: (ninsorAgent: ExtensionAPI, baseCwd: string) => void };
}

function attachBrainPipelineToPi(
  ninsorAgent: ExtensionAPI,
  baseCwd: string,
  deps: {
    runner: ProcessorRunner;
    retryTracker: TripWireRetryTracker;
    getSignalLane: () => Promise<SignalLane>;
    ensureSessionState: (sessionId: string) => {
      runId: string;
      stepIndex: number;
      state: Record<string, unknown>;
      messages: AgentMessage[];
      pendingRetryReason?: string;
      turnSpan?: ReturnType<typeof beginTraceSpan>;
    };
    deleteSessionState: (sessionId: string) => void;
    getHooks: () => BrainRuntimeHooks;
    dispatchFollowUp?: (sessionId: string, text: string) => Promise<void>;
  },
): void {
  const buildCtx = async (
    sessionId: string,
    cwd: string,
    state: Record<string, unknown>,
    runId: string,
  ): Promise<Omit<ProcessorContext, "abort">> => {
    const signalLane = await deps.getSignalLane();
    return {
      sessionId,
      threadId: sessionId,
      cwd,
      runId,
      retryCount: deps.retryTracker.getRetryCount(sessionId),
      signalLane,
      sendSignal: async (input) => {
        await signalLane.sendSignal({ ...input, threadId: sessionId });
      },
      state,
    };
  };

  ninsorAgent.on("agent_start", (_event, ctx) => {
    const sessionId = resolveSessionId(ctx);
    const s = deps.ensureSessionState(sessionId);
    // If the IPC entry point already registered the canonical traceId for this
    // session we reuse it; otherwise start a fresh trace so brain-only runs
    // (scheduled triggers, forks) are still correlated end to end.
    if (!getActiveTrace(sessionId)) beginTrace(sessionId);
    s.runId = randomUUID();
    s.stepIndex = 0;
    s.pendingRetryReason = undefined;
    s.turnSpan?.end();
    s.turnSpan = beginTraceSpan("brain.turn", resolveTraceContext(sessionId, { runId: s.runId }));
  });

  ninsorAgent.on("before_agent_start", async (event, ctx) => {
    const sessionId = resolveSessionId(ctx);
    const cwd = resolveCwd(ctx, baseCwd);
    const s = deps.ensureSessionState(sessionId);
    const promptText =
      (!("messageType" in event) || event.messageType === "user") &&
      "prompt" in event &&
      typeof event.prompt === "string"
        ? event.prompt
        : "";
    const builtPrompt = await safeHook("onBuildPrompt", sessionId, () =>
      deps.getHooks().onBuildPrompt?.({
        sessionId,
        cwd,
        prompt: promptText,
        systemPrompt: event.systemPrompt,
        rawEvent: event,
        rawCtx: ctx,
      }),
    );
    const assembledSystemPrompt = builtPrompt?.systemPrompt ?? event.systemPrompt;
    const baseCtx = await buildCtx(sessionId, cwd, s.state, s.runId);
    const declPromptHook = await runDeclarativeHooks({
      eventType: "UserPromptSubmit",
      sessionId,
      cwd,
      message: promptText,
    }).catch((): DeclarativeHookOutcome => ({ allowed: true, outputs: [] }));
    if (!declPromptHook.allowed || declPromptHook.outputs.length > 0) {
      safeHookSync("onHookExecuted", sessionId, () =>
        deps.getHooks().onHookExecuted?.({
          sessionId,
          eventType: "UserPromptSubmit",
          allowed: declPromptHook.allowed,
          reason: declPromptHook.blockedReason ?? declPromptHook.outputs.filter(Boolean).join(" ").slice(0, 140),
        }),
      );
    }
    if (!declPromptHook.allowed) {
      return {
        systemPrompt: `${assembledSystemPrompt}\n\n[Hook Notice]: ${declPromptHook.blockedReason ?? "Prompt blocked by declarative hook."}`,
        ...(builtPrompt?.message ? { message: builtPrompt.message } : {}),
      };
    }
    const span = beginTraceSpan("brain.pipeline.input", resolveTraceContext(sessionId, { runId: s.runId }));
    const outcome = await deps.runner.runProcessInput(baseCtx, {
      systemPrompt: assembledSystemPrompt,
      prompt: promptText,
      messages: s.messages,
    });
    span.end(outcome.aborted ? { aborted: true } : undefined);
    if (outcome.aborted) {
      return {
        systemPrompt: `${assembledSystemPrompt}\n\n[Brain Guard Notice]: ${outcome.reason}`,
        ...(builtPrompt?.message ? { message: builtPrompt.message } : {}),
      };
    }
    let nextSystemPrompt = outcome.value.systemPrompt;
    const hookRes = await safeHook("onBeforeAgentStart", sessionId, () =>
      deps.getHooks().onBeforeAgentStart?.({
        sessionId,
        threadId: sessionId,
        cwd,
        prompt: promptText,
        systemPrompt: nextSystemPrompt,
      }),
    );
    if (hookRes?.systemPrompt) {
      nextSystemPrompt = hookRes.systemPrompt;
    }
    if (builtPrompt?.message) {
      return { systemPrompt: nextSystemPrompt, message: builtPrompt.message };
    }
    return nextSystemPrompt !== event.systemPrompt ? { systemPrompt: nextSystemPrompt } : undefined;
  });

  ninsorAgent.on("tool_call", async (event, ctx) => {
    const sessionId = resolveSessionId(ctx);
    const cwd = resolveCwd(ctx, baseCwd);
    const toolName = String((event as { toolName?: unknown }).toolName ?? "");
    const rawInput = (event as { input?: Record<string, unknown> }).input;
    const res = await runDeclarativeHooks({
      eventType: "PreToolUse",
      sessionId,
      cwd,
      toolName,
      toolInput: rawInput,
    }).catch((): DeclarativeHookOutcome => ({ allowed: true, outputs: [] }));
    if (!res.allowed || res.outputs.length > 0) {
      safeHookSync("onHookExecuted", sessionId, () =>
        deps.getHooks().onHookExecuted?.({
          sessionId,
          eventType: "PreToolUse",
          toolName,
          allowed: res.allowed,
          reason: res.blockedReason ?? res.outputs.filter(Boolean).join(" ").slice(0, 140),
        }),
      );
    }
    if (!res.allowed) {
      return { block: true, reason: res.blockedReason ?? `Blocked by PreToolUse hook (${toolName})` };
    }
    return undefined;
  });

  ninsorAgent.on("tool_execution_end", async (event, ctx) => {
    const sessionId = resolveSessionId(ctx);
    const cwd = resolveCwd(ctx, baseCwd);
    const ev = event as { toolName?: unknown; args?: unknown; result?: unknown; isError?: unknown };
    const toolName = String(ev.toolName ?? "");
    safeHookSync("onToolExecutionEnd", sessionId, () =>
      deps.getHooks().onToolExecutionEnd?.({
        sessionId,
        toolName,
        args: ev.args,
        result: ev.result,
        isError: Boolean(ev.isError),
      }),
    );
    await runDeclarativeHooks({
      eventType: "PostToolUse",
      sessionId,
      cwd,
      toolName,
    }).catch(() => undefined);
  });

  ninsorAgent.on("context", async (event, ctx) => {
    const sessionId = resolveSessionId(ctx);
    const cwd = resolveCwd(ctx, baseCwd);
    const s = deps.ensureSessionState(sessionId);
    s.messages = event.messages;
    safeHookSync("onContextMessages", sessionId, () =>
      deps.getHooks().onContextMessages?.({ sessionId, messages: event.messages }),
    );
    const stepRunId = `${s.runId}:${s.stepIndex}`;
    const baseCtx = await buildCtx(sessionId, cwd, s.state, stepRunId);
    const recoveryHint = inferUnknownToolRecoveryHint(event.messages);
    if (recoveryHint && baseCtx.signalLane) {
      await baseCtx.signalLane.sendSignal({
        threadId: sessionId,
        category: "reactive",
        transient: true,
        tagName: "toolNameRecovery",
        contents: recoveryHint,
      }).catch(() => undefined);
    }
    const span = beginTraceSpan("brain.pipeline.inputStep", resolveTraceContext(sessionId, { runId: s.runId, stepRunId }));
    const outcome = await deps.runner.runProcessInputStep(baseCtx, {
      messages: event.messages,
      stepIndex: s.stepIndex,
    });
    span.end(outcome.aborted ? { aborted: true } : undefined);
    if (outcome.aborted) return undefined;
    if (outcome.value.messages !== event.messages) {
      return { messages: outcome.value.messages };
    }
    return undefined;
  });

  ninsorAgent.on("turn_end", async (event, ctx) => {
    const sessionId = resolveSessionId(ctx);
    const cwd = resolveCwd(ctx, baseCwd);
    const s = deps.ensureSessionState(sessionId);
    const stepRunId = `${s.runId}:${s.stepIndex}`;
    const baseCtx = await buildCtx(sessionId, cwd, s.state, stepRunId);
    const span = beginTraceSpan("brain.pipeline.outputStep", resolveTraceContext(sessionId, { runId: s.runId, stepRunId }));
    const outcome = await deps.runner.runProcessOutputStep(baseCtx, {
      assistantMessage: event.message,
      toolResultCount: event.toolResults.length,
      stepIndex: s.stepIndex,
    });
    span.end(outcome.aborted ? { aborted: true } : undefined);
    s.stepIndex += 1;

    const signalLane = await deps.getSignalLane();
    if (outcome.aborted && outcome.retry && deps.retryTracker.canRetry(sessionId)) {
      deps.retryTracker.consumeRetry(sessionId);
      s.pendingRetryReason = outcome.reason;
      const releaseSpan = beginTraceSpan("brain.signal.release", resolveTraceContext(sessionId, { runId: stepRunId }));
      await signalLane.releaseRun(stepRunId).catch(() => undefined);
      releaseSpan.end();
    } else {
      const ackSpan = beginTraceSpan("brain.signal.ack", resolveTraceContext(sessionId, { runId: stepRunId }));
      await signalLane.acknowledgeRun(stepRunId).catch(() => undefined);
      ackSpan.end();
    }
  });

  ninsorAgent.on("agent_end", async (event, ctx) => {
    const sessionId = resolveSessionId(ctx);
    const cwd = resolveCwd(ctx, baseCwd);
    const s = deps.ensureSessionState(sessionId);
    s.messages = event.messages;
    const baseCtx = await buildCtx(sessionId, cwd, s.state, s.runId);
    const finalText = extractTextFromMessages(event.messages);
    const span = beginTraceSpan("brain.pipeline.outputResult", resolveTraceContext(sessionId, { runId: s.runId }));
    const outcome = await deps.runner.runProcessOutputResult(baseCtx, {
      messages: event.messages,
      finalText,
    });
    span.end(outcome.aborted ? { aborted: true } : undefined);
    if (outcome.aborted && outcome.retry && deps.retryTracker.canRetry(sessionId)) {
      deps.retryTracker.consumeRetry(sessionId);
      s.pendingRetryReason = outcome.reason;
    }
  });

  ninsorAgent.on("agent_settled", async (event, ctx) => {
    const sessionId = resolveSessionId(ctx);
    const cwd = resolveCwd(ctx, baseCwd);
    const s = deps.ensureSessionState(sessionId);
    const triggerFollowUp = async (text: string): Promise<void> => {
      getAgentHostDeps().continuation?.markPending(sessionId);
      try {
        if (deps.dispatchFollowUp) {
          await deps.dispatchFollowUp(sessionId, text);
        } else if (typeof ninsorAgent.sendUserMessage === "function") {
          ninsorAgent.sendUserMessage(text, { deliverAs: "followUp" });
        }
      } catch (err) {
        getAgentHostDeps().continuation?.clearPending(sessionId);
        throw err;
      }
    };

    try {
      const turnAborted =
        Boolean((event as { aborted?: unknown } | undefined)?.aborted) ||
        hasFailedOrAbortedTail(s.messages);
      if (turnAborted) {
        s.pendingRetryReason = undefined;
        return;
      }

      if (s.pendingRetryReason) {
        const reason = s.pendingRetryReason;
        s.pendingRetryReason = undefined;
        await triggerFollowUp(`[TripWire Corrective Retry]: ${reason}`);
        return;
      }

      deps.retryTracker.reset(sessionId);
      await safeHook("onAgentSettled", sessionId, () =>
        deps.getHooks().onAgentSettled?.({
          sessionId,
          threadId: sessionId,
          cwd,
          lastAssistantText: extractTextFromMessages(s.messages),
          messages: s.messages,
          triggerFollowUp,
        }),
      );
      await runDeclarativeHooks({
        eventType: "Stop",
        sessionId,
        cwd,
        message: extractTextFromMessages(s.messages).slice(0, 1000),
      }).catch(() => undefined);
    } finally {
      // Turn duration = agent_start -> agent_settled for this run.
      s.turnSpan?.end();
      s.turnSpan = undefined;
    }
  });

  ninsorAgent.on("session_before_fork", async (event, ctx) => {
    const sessionId = resolveSessionId(ctx);
    await safeHook("onSessionFork", sessionId, () =>
      deps.getHooks().onSessionFork?.({
        sessionId,
        parentEntryId: event.entryId,
      }),
    );
    return undefined;
  });

  ninsorAgent.on("session_shutdown", async (_event, ctx) => {
    const sessionId = resolveSessionId(ctx);
    const s = deps.ensureSessionState(sessionId);
    s.turnSpan?.end();
    s.turnSpan = undefined;
    const signalLane = await deps.getSignalLane().catch(() => null);
    await signalLane?.releaseRun(s.runId).catch(() => undefined);
    deps.retryTracker.reset(sessionId);
    deps.deleteSessionState(sessionId);
    // Cancellation/cleanup: never leak an active trace past session teardown.
    endTrace(sessionId);
  });
}

function suggestToolFromCallArgs(args: Record<string, unknown> | undefined): string {
  if (!args) return "read, readBatch, grep, find, ls";
  if (Array.isArray(args.items)) return "readBatch";
  if (typeof args.path === "string" && (args.offset !== undefined || args.limit !== undefined)) return "read";
  if (typeof args.pattern === "string") return args.path !== undefined || args.glob !== undefined ? "grep or find" : "find or grep";
  if (typeof args.oldText === "string" && typeof args.newText === "string") return "edit";
  if (typeof args.command === "string") return "powershell or bash";
  if (typeof args.path === "string") return "read or ls";
  return "read, readBatch, grep, find, ls";
}

function inferUnknownToolRecoveryHint(messages: readonly AgentMessage[]): string | undefined {
  const unknownNames: string[] = [];
  const toolCallIds = new Set<string>();
  let assistantIdx = -1;

  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i] as {
      role?: unknown;
      isError?: unknown;
      toolCallId?: unknown;
      toolName?: unknown;
      content?: unknown;
    };
    if (msg?.role !== "toolResult") {
      assistantIdx = i;
      break;
    }
    if (!msg.isError) continue;
    const text = Array.isArray(msg.content)
      ? msg.content
          .map((p) => (p && typeof p === "object" && typeof (p as { text?: unknown }).text === "string" ? (p as { text: string }).text : ""))
          .join(" ")
      : typeof msg.content === "string"
        ? msg.content
        : "";
    const match = /^Tool\s+(\S+)\s+not found/i.exec(text.trim());
    if (match?.[1]) {
      unknownNames.push(match[1]);
      if (typeof msg.toolCallId === "string") toolCallIds.add(msg.toolCallId);
    }
  }

  if (unknownNames.length === 0) return undefined;

  const suggestions = new Set<string>();
  if (assistantIdx >= 0) {
    const assistant = messages[assistantIdx] as { role?: unknown; content?: unknown };
    if (assistant?.role === "assistant" && Array.isArray(assistant.content)) {
      for (const part of assistant.content) {
        if (!part || typeof part !== "object") continue;
        const tc = part as { id?: unknown; name?: unknown; arguments?: unknown; input?: unknown };
        const name = typeof tc.name === "string" ? tc.name : "";
        const id = typeof tc.id === "string" ? tc.id : "";
        if ((name && unknownNames.includes(name)) || (id && toolCallIds.has(id))) {
          const rawArgs = (tc.arguments ?? tc.input) as Record<string, unknown> | undefined;
          suggestions.add(suggestToolFromCallArgs(rawArgs));
        }
      }
    }
  }

  const candidateList = suggestions.size > 0 ? [...suggestions].join("; ") : "read, readBatch, grep, find, ls";
  return `Malformed or unregistered tool name(s) [${[...new Set(unknownNames)].join(", ")}] failed. Re-issue the call using the exact registered tool name (${candidateList}).`;
}

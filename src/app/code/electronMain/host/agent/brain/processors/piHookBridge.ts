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
  createWorkingMemorySignalProcessor,
} from "./builtinProcessors";
import { ProcessorRunner } from "./processorRunner";
import type { BrainProcessor, ProcessorContext } from "./processorTypes";
import { TripWireRetryTracker } from "./tripWire";
import { runDeclarativeHooks, type DeclarativeHookOutcome } from "../../permissions/declarativeHooks";
import { clearPendingBrainContinuation, markPendingBrainContinuation } from "../../composition/pendingContinuation";

export interface BrainRuntimeHooks {
  onBeforeAgentStart?: (ctx: {
    sessionId: string;
    threadId: string;
    cwd: string;
    prompt: string;
    systemPrompt: string;
  }) => Promise<{ systemPrompt?: string } | void> | { systemPrompt?: string } | void;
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
    createWorkingMemorySignalProcessor(),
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
    attach(pi: ExtensionAPI, baseCwd: string): void {
      attachBrainPipelineToPi(pi, baseCwd, {
        runner,
        retryTracker,
        getSignalLane,
        ensureSessionState,
        deleteSessionState: (sessionId) => sessionStates.delete(sessionId),
        getHooks: () => hooks,
        dispatchFollowUp: options?.dispatchFollowUp,
      });
    },
  } as BrainPipelineHandle & { attach: (pi: ExtensionAPI, baseCwd: string) => void };
}

function attachBrainPipelineToPi(
  pi: ExtensionAPI,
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

  pi.on("agent_start", (_event, ctx) => {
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

  pi.on("before_agent_start", async (event, ctx) => {
    const sessionId = resolveSessionId(ctx);
    const cwd = resolveCwd(ctx, baseCwd);
    const s = deps.ensureSessionState(sessionId);
    const promptText =
      (!("messageType" in event) || event.messageType === "user") &&
      "prompt" in event &&
      typeof event.prompt === "string"
        ? event.prompt
        : "";
    const baseCtx = await buildCtx(sessionId, cwd, s.state, s.runId);
    const declPromptHook = await runDeclarativeHooks({
      eventType: "UserPromptSubmit",
      sessionId,
      cwd,
      message: promptText,
    }).catch((): DeclarativeHookOutcome => ({ allowed: true, outputs: [] }));
    if (!declPromptHook.allowed) {
      return {
        systemPrompt: `${event.systemPrompt}\n\n[Hook Notice]: ${declPromptHook.blockedReason ?? "Prompt blocked by declarative hook."}`,
      };
    }
    const span = beginTraceSpan("brain.pipeline.input", resolveTraceContext(sessionId, { runId: s.runId }));
    const outcome = await deps.runner.runProcessInput(baseCtx, {
      systemPrompt: event.systemPrompt,
      prompt: promptText,
      messages: s.messages,
    });
    span.end(outcome.aborted ? { aborted: true } : undefined);
    if (outcome.aborted) {
      return {
        systemPrompt: `${event.systemPrompt}\n\n[Brain Guard Notice]: ${outcome.reason}`,
      };
    }
    let nextSystemPrompt = outcome.value.systemPrompt;
    const hookRes = await deps.getHooks().onBeforeAgentStart?.({
      sessionId,
      threadId: sessionId,
      cwd,
      prompt: promptText,
      systemPrompt: nextSystemPrompt,
    });
    if (hookRes?.systemPrompt) {
      nextSystemPrompt = hookRes.systemPrompt;
    }
    return nextSystemPrompt !== event.systemPrompt ? { systemPrompt: nextSystemPrompt } : undefined;
  });

  pi.on("tool_call", async (event, ctx) => {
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
    if (!res.allowed) {
      return { block: true, reason: res.blockedReason ?? `Blocked by PreToolUse hook (${toolName})` };
    }
    return undefined;
  });

  pi.on("tool_execution_end", async (event, ctx) => {
    const sessionId = resolveSessionId(ctx);
    const cwd = resolveCwd(ctx, baseCwd);
    const toolName = String((event as { toolName?: unknown }).toolName ?? "");
    await runDeclarativeHooks({
      eventType: "PostToolUse",
      sessionId,
      cwd,
      toolName,
    }).catch(() => undefined);
  });

  pi.on("context", async (event, ctx) => {
    const sessionId = resolveSessionId(ctx);
    const cwd = resolveCwd(ctx, baseCwd);
    const s = deps.ensureSessionState(sessionId);
    s.messages = event.messages;
    const stepRunId = `${s.runId}:${s.stepIndex}`;
    const baseCtx = await buildCtx(sessionId, cwd, s.state, stepRunId);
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

  pi.on("turn_end", async (event, ctx) => {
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

  pi.on("agent_end", async (event, ctx) => {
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

  pi.on("agent_settled", async (event, ctx) => {
    const sessionId = resolveSessionId(ctx);
    const cwd = resolveCwd(ctx, baseCwd);
    const s = deps.ensureSessionState(sessionId);
    const triggerFollowUp = async (text: string): Promise<void> => {
      markPendingBrainContinuation(sessionId);
      try {
        if (deps.dispatchFollowUp) {
          await deps.dispatchFollowUp(sessionId, text);
        } else if (typeof pi.sendUserMessage === "function") {
          pi.sendUserMessage(text, { deliverAs: "followUp" });
        }
      } catch (err) {
        clearPendingBrainContinuation(sessionId);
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
      await deps.getHooks().onAgentSettled?.({
        sessionId,
        threadId: sessionId,
        cwd,
        lastAssistantText: extractTextFromMessages(s.messages),
        messages: s.messages,
        triggerFollowUp,
      });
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

  pi.on("session_before_fork", async (event, ctx) => {
    const sessionId = resolveSessionId(ctx);
    await deps.getHooks().onSessionFork?.({
      sessionId,
      parentEntryId: event.entryId,
    });
    return undefined;
  });

  pi.on("session_shutdown", async (_event, ctx) => {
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

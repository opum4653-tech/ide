/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { AppService, type Context } from "@app/cordis";
import { emitNinsorSessionEvent } from "../host/ninsorAgent/ninsorAgentEventBridge";
import type {
  AgentHostRuntime,
  DeepSeekAgentCreateOptions,
  DeepSeekAgentFactory,
  DeepSeekAgentHandle,
  DeepSeekAgentOptions,
  DeepSeekAgentResumeOptions,
  DeepSeekAgentSetup,
  DeepSeekAgentView,
  DeepSeekInboxMessage,
  DeepSeekInboxTarget,
  DeepSeekNinsorAgentRuntime,
  DeepSeekToolDecision,
  RuntimeContext,
  SessionFacade,
} from "./deepseekTypes";
import {
  agentAssistantFailure,
  agentThrownFailure,
  appendAgentLeaseLifecycle,
  appendAgentSetupTransaction,
  createAgentInbox,
  createAgentScope,
  createInboxMessage,
  DEFAULT_AGENT_MAX_RETRIES,
  freezeToolResultSnapshot,
  jsonAgentValue,
  normalizedAgentOptions,
  persistAgentRequestError,
  restoreAgentCoordinates,
  restoreAgentRequest,
  restoreAgentSetupTransaction,
  runAgentWaterfall,
  textFromAgentMessage,
  textFromAgentMessages,
  type AgentRequestErrorAction,
  type AgentScopeCarrier,
} from "./deepseekAgentInbox";
import type { DeepSeekSessionService } from "./deepseekSessionModel";

type AgentReservation = NonNullable<Awaited<ReturnType<NonNullable<AgentHostRuntime["reserveAgent"]>>>>;

function bindLeaseToHandle(
  reservation: AgentReservation,
  source: DeepSeekNinsorAgentRuntime,
  id: string,
  handle: DeepSeekAgentHandle,
): void {
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let renewing = false;
  const baseDispose = handle.dispose;
  if (reservation.renew) {
    heartbeat = setInterval(() => {
      if (renewing) return;
      renewing = true;
      void Promise.resolve(reservation.renew?.()).then(() => {
        appendAgentLeaseLifecycle(source, "renew", reservation.token);
      }).catch(() => handle.agent.cancel(new Error(`dsh-agent-loop: reservation for "${id}" was lost`))).finally(() => { renewing = false; });
    }, reservation.heartbeatMs ?? 40_000);
  }
  handle.dispose = async () => {
    if (heartbeat) clearInterval(heartbeat);
    try {
      appendAgentLeaseLifecycle(source, "release", reservation.token);
      await baseDispose();
    } finally {
      await reservation.release();
    }
  };
}

export function createNinsorAgentFactory(context: Context): DeepSeekAgentFactory {
  const host = context.get("agentHost") as AgentHostRuntime | undefined;
  const createHostAgent = host?.createAgent;
  const resumeHostAgent = host?.resumeAgent;
  const registry = context.get("agents") as DeepSeekAgentService | undefined;
  if (!registry) throw new Error("dsh-agent-loop: agent registry is unavailable");
  const sessions = context.get("sessions") as DeepSeekSessionService | undefined;
  if (!sessions) throw new Error("dsh-agent-loop: session registry is unavailable");
  const live = new Map<string, DeepSeekAgentHandle>();
  const pendingIds = new Set<string>();
  const pending = new Set<Promise<unknown>>();
  const factoryAbort = new AbortController();
  let disposed = false;

  const lifecycleSignal = (caller?: AbortSignal): AbortSignal => {
    if (!caller) return factoryAbort.signal;
    return AbortSignal.any([caller, factoryAbort.signal]);
  };
  const raceLifecycle = async <T>(operation: Promise<T>, signal: AbortSignal, releaseLate?: (value: T) => void): Promise<T> => {
    if (signal.aborted) throw signal.reason instanceof Error ? signal.reason : new Error(String(signal.reason));
    let abortHandler: (() => void) | undefined;
    const aborted = new Promise<never>((_, reject) => {
      abortHandler = () => reject(signal.reason instanceof Error ? signal.reason : new Error(String(signal.reason)));
      signal.addEventListener("abort", abortHandler, { once: true });
    });
    try {
      return await Promise.race([operation, aborted]);
    } catch (error) {
      if (signal.aborted && releaseLate) void operation.then(releaseLate, () => undefined);
      throw error;
    } finally {
      if (abortHandler) signal.removeEventListener("abort", abortHandler);
    }
  };

  const register = async (ownerCtx: Context, id: string, source: DeepSeekNinsorAgentRuntime, options: DeepSeekAgentOptions, setup: DeepSeekAgentSetup | undefined, signal: AbortSignal | undefined, lifecycleSource: "startup" | "resume"): Promise<DeepSeekAgentHandle> => {
    const scoped = createAgentScope(ownerCtx);
    const agentContext = scoped.context.extend({ agent: undefined });
    const agentCarrier = scoped.carrier;
    let requestOptions: DeepSeekAgentOptions = normalizedAgentOptions(options);
    const restoredRequest = lifecycleSource === "resume" ? restoreAgentRequest(source) : undefined;
    if (restoredRequest) requestOptions = { ...requestOptions, ...restoredRequest };
    const restoredSetup = lifecycleSource === "resume" ? restoreAgentSetupTransaction(source) : undefined;
    let setupRevision = (restoredSetup?.revision ?? 0) + 1;
    let setupTransactionStarted = false;
    if (restoredSetup?.operation === "begin") {
      appendAgentSetupTransaction(source, "rollback", lifecycleSource, setupRevision, {
        reason: "recovered-incomplete-setup",
        recoveredRevision: restoredSetup.revision,
      });
      setupRevision += 1;
    }
    let setupDispose: (() => void | Promise<void>) | undefined;
    let detach: (() => void) | undefined;
    let detachSession: (() => void) | undefined;
    let unsubscribeSource: (() => void) | undefined;
    let disposePromise: Promise<void> | undefined;
    let releaseOwner: (() => void) | undefined;
    const ownerAbort = new AbortController();
    const agentSignal = signal ? AbortSignal.any([signal, ownerAbort.signal]) : ownerAbort.signal;
    const inbox = createAgentInbox(source);
    const restoredCoordinates = restoreAgentCoordinates(source);
    let turn = restoredCoordinates.turn;
    let step = restoredCoordinates.step;
    let status: "idle" | "running" = "idle";
    let promptQueue = Promise.resolve();
    let runPrompt!: (text: string) => Promise<void>;
    let wakePrompt!: (target: DeepSeekInboxTarget) => Promise<void>;
    let activeRequestController: AbortController | undefined;
    let suppressNextAgentStart = 0;
    let suppressNextTurnStart = 0;

    const emitAgentEvent = (type: string, data?: unknown, notify = true): void => {
      const payload = { agent, sessionId: id, ...(data && typeof data === "object" ? data as Record<string, unknown> : {}) };
      if (notify) context.emit(agentCarrier, type, payload);
      const persisted = { agentId: id, sessionId: id, ...(data && typeof data === "object" ? data as Record<string, unknown> : {}) };
      source.appendCustomEntry?.("deepseek/agent-event", { version: 1, type, data: jsonAgentValue(persisted) });
    };
    const abortAgent = async (cause?: unknown): Promise<void> => {
      activeRequestController?.abort(cause);
      await source.abort();
    };

    const runQueuedPrompt = (target: DeepSeekInboxTarget): Promise<void> => {
      const operation = async (): Promise<void> => {
        const operationController = new AbortController();
        activeRequestController = operationController;
        try {
          const claimedMessages = inbox.claim(target);
          if (claimedMessages.length === 0) return;
          const requestTurn = turn + 1;
          const requestStep = 1;
          const requestSignal = AbortSignal.any([agentSignal, operationController.signal]);
          requestSignal.throwIfAborted();
          turn = requestTurn;
          step = requestStep;
          status = "running";
          emitAgentEvent("agent/status", { status });
          emitAgentEvent("agent/start", { source: lifecycleSource });
          emitAgentEvent("turn/start", { turn });
          for (const message of claimedMessages) emitAgentEvent("agent/inbox/claimed", { message, turn });
          const proposedMessages = claimedMessages;
          const preStep = await runAgentWaterfall(context, agentCarrier, "agent/pre-step", {
            agent,
            messages: proposedMessages,
            turn: requestTurn,
            step: requestStep,
            signal: requestSignal,
          }, async () => ({ kind: "enter", messages: proposedMessages }));
          requestSignal.throwIfAborted();
          const acceptedMessages = preStep.kind === "enter" ? preStep.messages : proposedMessages;
          emitAgentEvent("agent/pre-step", { messages: acceptedMessages, turn: requestTurn, step: requestStep, phase: "preflight" }, false);
          if (preStep.kind === "reject") {
            emitAgentEvent("turn/end", { turn: requestTurn, reason: { kind: "blocked" } });
            status = "idle";
            emitAgentEvent("agent/status", { status });
            emitAgentEvent("agent/end", { turn: requestTurn, step: requestStep });
            return;
          }
          const acceptedText = textFromAgentMessages(acceptedMessages);
          if (!acceptedText) throw new Error("dsh-agent-loop: agent/pre-step produced no text-compatible messages");
          emitAgentEvent("step/start", { turn: requestTurn, step: requestStep });
          const requested = await runAgentWaterfall(context, agentCarrier, "agent/request", {
            agent,
            turn: requestTurn,
            step: requestStep,
            signal: requestSignal,
            provider: requestOptions.provider,
            model: requestOptions.model,
          }, async () => ({ provider: requestOptions.provider, model: requestOptions.model }));
          requestSignal.throwIfAborted();
          const requestedRecord = requested && typeof requested === "object" ? requested as Record<string, unknown> : {};
          const provider = typeof requestedRecord.provider === "string" && requestedRecord.provider.trim() ? requestedRecord.provider : requestOptions.provider;
          const model = typeof requestedRecord.model === "string" && requestedRecord.model.trim() ? requestedRecord.model : requestOptions.model;
          const maxTokens = typeof requestedRecord.maxTokens === "number" && Number.isSafeInteger(requestedRecord.maxTokens) && requestedRecord.maxTokens > 0 ? requestedRecord.maxTokens : requestOptions.maxTokens;
          const maxRetries = typeof requestedRecord.maxRetries === "number" && Number.isSafeInteger(requestedRecord.maxRetries) && requestedRecord.maxRetries >= 0 ? Math.min(requestedRecord.maxRetries, 10) : requestOptions.maxRetries;
          if (provider && model) {
            requestOptions = normalizedAgentOptions({ provider, model, ...(maxTokens === undefined ? {} : { maxTokens }), ...(maxRetries === undefined ? {} : { maxRetries }) });
            source.appendCustomEntry?.("deepseek/agent-request", jsonAgentValue({ version: 1, ...requestOptions }));
            if (source.setModel) await source.setModel(provider, model);
          }
          suppressNextAgentStart += 1;
          suppressNextTurnStart += 1;
          let attempts = 0;
          while (true) {
            attempts += 1;
            if (attempts > 1) {
              suppressNextAgentStart += 1;
              suppressNextTurnStart += 1;
            }
            try {
              await source.prompt(acceptedText);
            } catch (error) {
              if (requestSignal.aborted) throw error;
              const failure = agentThrownFailure(error);
              const action = await runAgentWaterfall<AgentRequestErrorAction>(context, agentCarrier, "agent/request-error", { agent, turn: requestTurn, step: requestStep, provider: requestOptions.provider, failure, signal: requestSignal }, async () => undefined);
              requestSignal.throwIfAborted();
              persistAgentRequestError(source, { turn: requestTurn, step: requestStep, attempt: attempts, failure, action: action?.kind ?? "stop" });
              if (action?.kind === "retry" && failure.retryable && attempts <= (requestOptions.maxRetries ?? DEFAULT_AGENT_MAX_RETRIES)) continue;
              throw error;
            }
            const failure = agentAssistantFailure(source.messages);
            if (!failure) return;
            if (requestSignal.aborted) throw requestSignal.reason instanceof Error ? requestSignal.reason : new Error(String(requestSignal.reason));
            const action = await runAgentWaterfall<AgentRequestErrorAction>(context, agentCarrier, "agent/request-error", { agent, turn: requestTurn, step: requestStep, provider: requestOptions.provider, failure, signal: requestSignal }, async () => undefined);
            requestSignal.throwIfAborted();
            persistAgentRequestError(source, { turn: requestTurn, step: requestStep, attempt: attempts, failure, action: action?.kind ?? "stop" });
            if (action?.kind === "retry" && failure.retryable && attempts <= (requestOptions.maxRetries ?? DEFAULT_AGENT_MAX_RETRIES)) continue;
            return;
          }
        } finally {
          activeRequestController = undefined;
        }
      };
      const queued = promptQueue.then(operation, operation);
      promptQueue = queued.catch(() => undefined);
      return queued;
    };
    wakePrompt = (target: DeepSeekInboxTarget): Promise<void> => runQueuedPrompt(target);
    runPrompt = (text: string): Promise<void> => {
      const message = createInboxMessage(text);
      inbox.append("next-turn", message);
      return wakePrompt("next-turn");
    };
    const routeQueuedMessage = (text: string, target: DeepSeekInboxTarget): Promise<void> => {
      const message = createInboxMessage(text);
      inbox.append(target, message);
      return wakePrompt(target);
    };

    const session: SessionFacade = {
      id,
      sessionId: id,
      cwd: source.cwd,
      messages: source.messages,
      prompt: (text) => runPrompt(text),
      steer: (text) => routeQueuedMessage(text, "next-step"),
      followUp: (text) => routeQueuedMessage(text, "next-turn"),
      abort: abortAgent,
      subscribe: source.subscribe,
    };
    const agent: DeepSeekAgentView = {
      id,
      get options() { return { ...requestOptions }; },
      session,
      get sessionId() { return id; },
      get cwd() { return source.cwd; },
      get modelId() { return source.modelId; },
      get messages() { return source.messages; },
      prompt: runPrompt,
      steer: (text) => routeQueuedMessage(text, "next-step"),
      followUp: (text) => routeQueuedMessage(text, "next-turn"),
      abort: abortAgent,
      subscribe: source.subscribe,
      inbox,
      get status() { return status === "running" || source.isStreaming ? "running" : "idle"; },
      ctx: agentContext,
      cancel: (cause) => { void abortAgent(cause); },
      whenIdle: source.waitForIdle,
      runMaintenance: async <T>(task: (runSignal: AbortSignal) => Promise<T>) => {
        await source.waitForIdle();
        const controller = new AbortController();
        try { return await task(controller.signal); } finally { controller.abort(); }
      },
      send: (message, target, wakeup) => {
        const text = textFromAgentMessage(message);
        if (!text) return;
        inbox.append(target, createInboxMessage(message));
        if (wakeup) void wakePrompt(target);
      },
      followup: (message) => {
        const text = textFromAgentMessage(message);
        if (!text) return;
        inbox.append("next-turn", createInboxMessage(message));
        void wakePrompt("next-turn");
      },
      inject: (message) => { const text = textFromAgentMessage(message); if (text) void source.inject(text); },
    };

    source.setToolAgent?.(agent);
    source.setToolHooks?.({
      preExecute: async (execution) => {
        const result = await runAgentWaterfall<DeepSeekToolDecision>(context, agentCarrier, "tools/pre-execute", { ...execution, agent }, async () => ({ kind: "allow" }));
        return result?.kind === "reject" ? result : { kind: "allow" };
      },
      execute: (execution, next) => runAgentWaterfall(context, agentCarrier, "tools/execute", { ...execution, agent }, next),
      postExecute: async (execution, result) => {
        const serial = (context as unknown as { serial?: (thisArg: AgentScopeCarrier, event: string, execution: unknown, result: unknown, next: () => Promise<unknown>) => Promise<unknown> }).serial;
        if (!serial) return result;
        const outcome = await serial(agentCarrier, "tools/post-execute", { ...execution, agent }, result, async () => result);
        return outcome === undefined ? result : outcome;
      },
      result: async (execution, result) => {
        const observedExecution = Object.freeze({ ...execution, agent });
        const observedResult = freezeToolResultSnapshot(result);
        await context.parallel(agentCarrier, "tools/result", observedExecution, observedResult).catch(() => undefined);
      },
    });
    (agentContext as Context & { agent?: DeepSeekAgentView }).agent = agent;

    const handle: DeepSeekAgentHandle = {
      agent,
      dispose: async () => {
        if (disposePromise) return disposePromise;
        disposePromise = (async () => {
          let failure: unknown;
          try { unsubscribeSource?.(); } catch (error) { failure = error; }
          try { await source.dispose(); } catch (error) { failure ??= error; }
          try { source.setToolHooks?.(undefined); source.setToolAgent?.(undefined); } catch (error) { failure ??= error; }
          try { detach?.(); } catch (error) { failure ??= error; }
          try { detachSession?.(); } catch (error) { failure ??= error; }
          try { await setupDispose?.(); } catch (error) { failure ??= error; }
          live.delete(id);
          releaseOwner?.();
          if (failure) throw failure;
        })();
        await disposePromise;
      },
    };

    try {
      if (restoredRequest?.provider && restoredRequest.model && source.setModel) {
        await source.setModel(restoredRequest.provider, restoredRequest.model);
      }
      releaseOwner = ownerCtx.effect(() => async () => {
        ownerAbort.abort(new Error(`dsh-agent-loop: agent "${id}" owner disposed`));
        await handle.dispose();
      }, `dsh-agent-loop: ${id} owner cleanup`);
      agentSignal.throwIfAborted();
      detachSession = sessions.registerLiveSession(session);
      unsubscribeSource = source.subscribe((event) => {
        if (!event || typeof event !== "object" || typeof (event as { type?: unknown }).type !== "string") return;
        const sessionEvent = { ...(event as Record<string, unknown>), sessionId: id } as unknown as { type: string; [key: string]: unknown };
        if (sessionEvent.type === "agent_start") {
          if (suppressNextAgentStart > 0) {
            suppressNextAgentStart -= 1;
            emitNinsorSessionEvent(context, session, sessionEvent);
            return;
          }
          turn += 1;
          step = 0;
          status = "running";
          emitAgentEvent("agent/status", { status });
          emitAgentEvent("agent/start", { source: lifecycleSource });
        } else if (sessionEvent.type === "turn_start") {
          if (suppressNextTurnStart > 0) {
            suppressNextTurnStart -= 1;
            emitNinsorSessionEvent(context, session, sessionEvent);
            return;
          }
          step += 1;
          let claimed: DeepSeekInboxMessage[] = [];
          if (inbox.hasPending) {
            claimed = inbox.claim(step === 1 ? "next-turn" : "next-step");
            for (const message of claimed) emitAgentEvent("agent/inbox/claimed", { message, turn });
          }
          if (step === 1) emitAgentEvent("turn/start", { turn });
          emitAgentEvent("step/start", { turn, step });
          emitAgentEvent("agent/pre-step", { messages: claimed, turn, step });
        } else if (sessionEvent.type === "turn_end") {
          emitAgentEvent("step/end", { turn, step, reason: sessionEvent.message });
        } else if (sessionEvent.type === "agent_end") {
          status = "idle";
          emitAgentEvent("turn/end", { turn, reason: sessionEvent.messages });
          emitAgentEvent("agent/status", { status });
          emitAgentEvent("agent/end", { turn, step });
        } else if (sessionEvent.type === "tool_execution_start") {
          emitAgentEvent("tool/start", { turn, step, toolCallId: sessionEvent.toolCallId, toolName: sessionEvent.toolName, args: sessionEvent.args });
          emitAgentEvent("tools/pre-execute", { turn, step, toolCallId: sessionEvent.toolCallId, toolName: sessionEvent.toolName, args: sessionEvent.args });
        } else if (sessionEvent.type === "tool_execution_update") {
          emitAgentEvent("tool/update", { turn, step, toolCallId: sessionEvent.toolCallId, toolName: sessionEvent.toolName, args: sessionEvent.args, partialResult: sessionEvent.partialResult });
        } else if (sessionEvent.type === "tool_execution_end") {
          emitAgentEvent("tool/end", { turn, step, toolCallId: sessionEvent.toolCallId, toolName: sessionEvent.toolName, result: sessionEvent.result, isError: sessionEvent.isError });
          emitAgentEvent("tool/result", { turn, step, toolCallId: sessionEvent.toolCallId, toolName: sessionEvent.toolName, result: sessionEvent.result, isError: sessionEvent.isError });
        }
        emitNinsorSessionEvent(context, session, sessionEvent);
      });
      if (setup) {
        appendAgentSetupTransaction(source, "begin", lifecycleSource, setupRevision);
        setupTransactionStarted = true;
        const setupJob = Promise.resolve().then(() => setup(agentContext));
        const result = await raceLifecycle(setupJob, agentSignal, (late) => {
          if (typeof late === "function") void Promise.resolve(late()).catch(() => undefined);
        });
        if (typeof result === "function") setupDispose = result;
      }
      agentSignal.throwIfAborted();
      if (setupTransactionStarted) appendAgentSetupTransaction(source, "commit", lifecycleSource, setupRevision);
      detach = registry.registerAgent(agent);
      live.set(id, handle);
      context.emit(agentCarrier, "agent/session-start", { agent, source: lifecycleSource });
      return handle;
    } catch (error) {
      if (setupTransactionStarted) {
        appendAgentSetupTransaction(source, "rollback", lifecycleSource, setupRevision, { reason: error instanceof Error ? error.message : String(error) });
      }
      await handle.dispose().catch(() => undefined);
      throw error;
    }
  };

  const createAgent = async (ownerCtx: Context, options: DeepSeekAgentCreateOptions): Promise<DeepSeekAgentHandle> => {
    if (disposed) throw new Error("dsh-agent-loop: agent factory is disposed");
    if (!createHostAgent) throw new Error("dsh-agent-loop: Pi agent lifecycle is unavailable");
    const id = options.sessionId;
    if (!id || live.has(id) || pendingIds.has(id)) throw new Error(`dsh-agent-loop: agent "${id}" is already live or invalid`);
    pendingIds.add(id);
    const signal = lifecycleSignal(options.signal);
    let reservation: AgentReservation | undefined;
    let reservationTransferred = false;
    try {
      reservation = await host?.reserveAgent?.(id, "create");
      const persisted = await raceLifecycle(host?.listAllSessions?.() ?? Promise.resolve([]), signal);
      if (persisted?.some((entry) => entry && typeof entry === "object" && (entry as { id?: unknown }).id === id)) {
        throw new Error(`dsh-agent-loop: session "${id}" already exists`);
      }
      signal.throwIfAborted();
      const source = await raceLifecycle(createHostAgent({
        sessionId: id,
        cwd: options.meta?.cwd,
        parentSession: options.meta?.parentSession,
        provider: options.agentOptions?.provider,
        model: options.agentOptions?.model,
        maxTokens: options.agentOptions?.maxTokens,
        seed: options.seed,
        signal,
      }), signal, (late) => { void late.dispose().catch(() => undefined); });
      try {
        if (reservation) appendAgentLeaseLifecycle(source, "begin", reservation.token);
        const handle = await register(ownerCtx, id, source, options.agentOptions ?? {}, options.setup, signal, "startup");
        if (reservation) {
          bindLeaseToHandle(reservation, source, id, handle);
          reservationTransferred = true;
        }
        return handle;
      } catch (error) {
        await source.dispose().catch(() => undefined);
        throw error;
      }
    } finally {
      if (reservation && !reservationTransferred) await Promise.resolve(reservation.release()).catch(() => undefined);
      pendingIds.delete(id);
    }
  };

  const resume = async (ownerCtx: Context, options: DeepSeekAgentResumeOptions): Promise<DeepSeekAgentHandle> => {
    if (disposed) throw new Error("dsh-agent-loop: agent factory is disposed");
    if (!resumeHostAgent) throw new Error("dsh-agent-loop: Pi agent lifecycle is unavailable");
    const id = options.resumeSessionId;
    if (!id || live.has(id) || pendingIds.has(id)) throw new Error(`dsh-agent-loop: agent "${id}" is already live or invalid`);
    pendingIds.add(id);
    const signal = lifecycleSignal(options.signal);
    let reservation: AgentReservation | undefined;
    let reservationTransferred = false;
    const persistence = context.get("sessionPersistence") as { prepare?: (sessionId: string, signal?: AbortSignal) => Promise<{ dispose: () => void }> } | undefined;
    try {
      reservation = await host?.reserveAgent?.(id, "resume");
      if (!persistence?.prepare) throw new Error("dsh-agent-loop: session persistence is unavailable");
      const preparation = await raceLifecycle(persistence.prepare(id, signal), signal, (late) => { late.dispose(); });
      try {
        signal.throwIfAborted();
        const source = await raceLifecycle(resumeHostAgent({
          sessionId: id,
          provider: options.agentOptions?.provider,
          model: options.agentOptions?.model,
          maxTokens: options.agentOptions?.maxTokens,
          signal,
        }), signal, (late) => { void late.dispose().catch(() => undefined); });
        try {
          if (reservation) appendAgentLeaseLifecycle(source, "begin", reservation.token);
          const handle = await register(ownerCtx, id, source, options.agentOptions ?? {}, options.setup, signal, "resume");
          if (reservation) {
            bindLeaseToHandle(reservation, source, id, handle);
            reservationTransferred = true;
          }
          return handle;
        } catch (error) {
          await source.dispose().catch(() => undefined);
          throw error;
        }
      } finally {
        preparation.dispose();
      }
    } finally {
      if (reservation && !reservationTransferred) await Promise.resolve(reservation.release()).catch(() => undefined);
      pendingIds.delete(id);
    }
  };

  const track = <T>(job: Promise<T>): Promise<T> => {
    pending.add(job);
    void job.then(() => { pending.delete(job); }, () => { pending.delete(job); });
    return job;
  };
  return {
    createAgent: (ownerCtx, options) => track(createAgent(ownerCtx, options)),
    resume: (ownerCtx, options) => track(resume(ownerCtx, options)),
    async dispose() {
      if (disposed) return;
      disposed = true;
      factoryAbort.abort(new Error("dsh-agent-loop: agent factory is disposed"));
      await Promise.allSettled([...pending]);
      await Promise.all([...live.values()].map((handle) => handle.dispose()));
    },
  };
}

export class DeepSeekAgentService extends AppService {
  static override provide = "agents";
  static inject = ["sessions"];
  private readonly context: RuntimeContext;
  private factory: DeepSeekAgentFactory | undefined;
  private readonly liveAgents = new Map<string, DeepSeekAgentView>();

  constructor(ctx: Context) {
    super(ctx, "agents");
    this.context = ctx as RuntimeContext;
  }

  private getCompatSessions(): DeepSeekSessionService | undefined {
    return (this.context.get("dshSessions") as DeepSeekSessionService | undefined)
      ?? (this.context.get("sessions") as DeepSeekSessionService | undefined);
  }

  get(id?: string): SessionFacade | undefined {
    const live = id ? this.liveAgents.get(id) : undefined;
    if (live) return live;
    return this.getCompatSessions()?.get(id)
      ?? (this.context.get("session") as DeepSeekSessionService | undefined)?.get(id);
  }

  list(): SessionFacade[] {
    const existing = this.getCompatSessions()?.list()
      ?? (this.context.get("session") as DeepSeekSessionService | undefined)?.list()
      ?? [];
    return [...existing, ...[...this.liveAgents.values()].filter((agent) => !existing.some((session) => session.sessionId === agent.id))];
  }

  currentInitiator(): SessionFacade | undefined {
    return this.get();
  }

  setFactory(factory: DeepSeekAgentFactory): () => void {
    if (this.factory) throw new Error("dsh-agent: an agent factory is already registered");
    this.factory = factory;
    return () => {
      if (this.factory === factory) this.factory = undefined;
    };
  }

  async create(options: DeepSeekAgentCreateOptions): Promise<DeepSeekAgentHandle> {
    if (!this.factory) throw new Error("no agent factory registered (load an agent-loop plugin)");
    return this.factory.createAgent(this.context, options);
  }

  async resume(options: DeepSeekAgentResumeOptions): Promise<DeepSeekAgentHandle> {
    if (!this.factory) throw new Error("no agent factory registered (load an agent-loop plugin)");
    return this.factory.resume(this.context, options);
  }

  registerAgent(agent: DeepSeekAgentView): () => void {
    if (this.liveAgents.has(agent.id)) throw new Error(`dsh-agent: agent "${agent.id}" is already registered`);
    this.liveAgents.set(agent.id, agent);
    this.ctx.emit("agent/created", { agent });
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      if (this.liveAgents.get(agent.id) !== agent) return;
      this.liveAgents.delete(agent.id);
      this.ctx.emit("agent/disposed", { agent });
    };
  }
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import { InputGuardrailTripwireTriggered, Runner, type Agent } from "@openai/agents-core";
import { createNinsorModelProvider, type NinsorAgentModelInvokeFn } from "../providers/openaiModelProvider";
import { SdkAbortError, SdkError, SdkGuardrailError, SdkTimeoutError } from "./errors";
import type { SdkEvent } from "./events";
import {
  NEVER_CONFIRM_POLICY,
  shouldConfirmAction,
  type ConfirmationPolicy,
  type SdkSecurityRisk,
} from "./security";
import type { SdkTracer } from "./tracing";

export interface SdkLocalRunnerOptions {
  modelInvoker: NinsorAgentModelInvokeFn;
  modelName?: string;
  maxTurns?: number;
  timeoutMs?: number;
  confirmationPolicy?: ConfirmationPolicy;
  sessionId?: string;
  tracer?: SdkTracer;
  onEvent?: (event: SdkEvent) => void;
}

export interface SdkRunOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  maxTurns?: number;
}

export interface SdkRunResult<TOutput = unknown> {
  sessionId: string;
  traceId?: string;
  finalOutput: TOutput;
  events: SdkEvent[];
  durationMs: number;
}

export class SdkLocalRunner {
  readonly sessionId: string;
  private readonly runner: Runner;
  private readonly maxTurns: number;
  private readonly defaultTimeoutMs?: number;
  private readonly confirmationPolicy: ConfirmationPolicy;
  private readonly tracer?: SdkTracer;
  private readonly onEvent?: (event: SdkEvent) => void;
  private disposed = false;

  constructor(options: SdkLocalRunnerOptions) {
    this.sessionId = options.sessionId?.trim() || randomUUID();
    this.maxTurns = options.maxTurns ?? 10;
    this.defaultTimeoutMs = options.timeoutMs;
    this.confirmationPolicy = options.confirmationPolicy ?? NEVER_CONFIRM_POLICY;
    this.tracer = options.tracer;
    this.onEvent = options.onEvent;
    const modelProvider = createNinsorModelProvider(options.modelInvoker);
    this.runner = new Runner({
      modelProvider,
      ...(options.modelName ? { model: options.modelName } : {}),
    });
  }

  requiresConfirmation(risk: SdkSecurityRisk): boolean {
    return shouldConfirmAction(this.confirmationPolicy, risk);
  }

  dispose(): void {
    this.disposed = true;
  }

  async run<TOutput = unknown>(
    agent: Agent<any, any>,
    input: string,
    runOptions: SdkRunOptions = {},
  ): Promise<SdkRunResult<TOutput>> {
    if (this.disposed) {
      throw new SdkError("Cannot run on a disposed SdkLocalRunner", { code: "INVALID_CONFIG" });
    }
    const startedAt = Date.now();
    const events: SdkEvent[] = [];
    const emit = (event: SdkEvent): void => {
      events.push(event);
      this.onEvent?.(event);
    };

    const timeoutMs = runOptions.timeoutMs ?? this.defaultTimeoutMs;
    const controller = new AbortController();
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onExternalAbort = (): void => {
      controller.abort();
    };

    if (runOptions.signal) {
      if (runOptions.signal.aborted) {
        throw new SdkAbortError();
      }
      runOptions.signal.addEventListener("abort", onExternalAbort, { once: true });
    }
    if (timeoutMs && timeoutMs > 0) {
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);
    }

    const span = this.tracer?.startSpan("sdk.run", {
      sessionId: this.sessionId,
      agentName: agent.name,
      maxTurns: runOptions.maxTurns ?? this.maxTurns,
    });

    emit({
      kind: "statusUpdate",
      sessionId: this.sessionId,
      timestamp: Date.now(),
      status: "running",
    });
    emit({
      kind: "message",
      sessionId: this.sessionId,
      timestamp: Date.now(),
      role: "user",
      text: input,
      complete: true,
    });

    try {
      const execPromise = this.runner.run(agent, input, {
        maxTurns: runOptions.maxTurns ?? this.maxTurns,
        signal: controller.signal,
      });
      const abortPromise = new Promise<never>((_resolve, reject) => {
        controller.signal.addEventListener(
          "abort",
          () => {
            reject(timedOut ? new SdkTimeoutError(timeoutMs ?? 0) : new SdkAbortError());
          },
          { once: true },
        );
      });
      const result = await Promise.race([execPromise, abortPromise]);
      const finalOutput = result.finalOutput as TOutput;
      const text = typeof finalOutput === "string" ? finalOutput : JSON.stringify(finalOutput);
      emit({
        kind: "message",
        sessionId: this.sessionId,
        timestamp: Date.now(),
        role: "assistant",
        text,
        complete: true,
      });
      emit({
        kind: "statusUpdate",
        sessionId: this.sessionId,
        timestamp: Date.now(),
        status: "finished",
      });
      span?.end("ok");
      return {
        sessionId: this.sessionId,
        traceId: span?.traceId,
        finalOutput,
        events,
        durationMs: Date.now() - startedAt,
      };
    } catch (error) {
      let normalized: SdkError;
      if (error instanceof SdkError) {
        normalized = error;
      } else if (error instanceof InputGuardrailTripwireTriggered) {
        const guardrailName = error.result?.guardrail?.name;
        normalized = new SdkGuardrailError(error.message, guardrailName, error);
      } else {
        normalized = new SdkError(error instanceof Error ? error.message : String(error), { cause: error });
      }
      emit({
        kind: "error",
        sessionId: this.sessionId,
        timestamp: Date.now(),
        message: normalized.message,
        code: normalized.code,
        retryable: normalized.retryable,
      });
      span?.end("error", normalized.message);
      throw normalized;
    } finally {
      if (timer) clearTimeout(timer);
      if (runOptions.signal) {
        runOptions.signal.removeEventListener("abort", onExternalAbort);
      }
    }
  }

  async *stream<TOutput = unknown>(
    agent: Agent<any, any>,
    input: string,
    runOptions: SdkRunOptions = {},
  ): AsyncGenerator<SdkEvent, SdkRunResult<TOutput>, void> {
    const queue: SdkEvent[] = [];
    let notify: (() => void) | undefined;
    let done = false;
    let runError: unknown;
    let runResult: SdkRunResult<TOutput> | undefined;

    const push = (event: SdkEvent): void => {
      queue.push(event);
      notify?.();
      notify = undefined;
    };

    const prevOnEvent = this.onEvent;
    const tempRunner = new SdkLocalRunner({
      sessionId: this.sessionId,
      modelInvoker: async (req) => {
        const model = await (this.runner as unknown as { config: { modelProvider: { getModel: (name?: string) => { getResponse: (r: unknown) => Promise<unknown> } } } }).config.modelProvider.getModel(req.modelName);
        const resp = (await model.getResponse({
          systemInstructions: req.system,
          input: req.prompt,
          signal: req.signal,
        })) as { output?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }> };
        const text = resp.output?.[0]?.content?.[0]?.text ?? "";
        return { text };
      },
      maxTurns: runOptions.maxTurns ?? this.maxTurns,
      timeoutMs: runOptions.timeoutMs ?? this.defaultTimeoutMs,
      confirmationPolicy: this.confirmationPolicy,
      tracer: this.tracer,
      onEvent: (event) => {
        prevOnEvent?.(event);
        push(event);
      },
    });

    const promise = tempRunner
      .run<TOutput>(agent, input, runOptions)
      .then((res) => {
        runResult = res;
      })
      .catch((err) => {
        runError = err;
      })
      .finally(() => {
        done = true;
        notify?.();
        notify = undefined;
      });

    while (!done || queue.length > 0) {
      if (queue.length === 0) {
        await new Promise<void>((resolve) => {
          notify = resolve;
        });
      }
      while (queue.length > 0) {
        yield queue.shift()!;
      }
    }

    await promise;
    if (runError !== undefined) {
      throw runError;
    }
    return runResult!;
  }
}

export function createLocalRunner(options: SdkLocalRunnerOptions): SdkLocalRunner {
  return new SdkLocalRunner(options);
}

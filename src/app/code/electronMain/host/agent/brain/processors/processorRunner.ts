/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/processors/runner.ts`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { beginTraceSpan, resolveTraceContext } from "../observability/trace";
import { recordBrainEvent } from "../observability/spanTracer";
import type { BrainProcessor, ProcessorContext } from "./processorTypes";
import { isTripWire, TripWire, type TripWireOptions } from "./tripWire";

type ProcessorStage = "processInput" | "processInputStep" | "processOutputStep" | "processOutputResult";

export type ProcessorRunOutcome<T> =
  | { aborted: false; value: T }
  | {
      aborted: true;
      reason: string;
      retry: boolean;
      processorId: string;
      metadata?: unknown;
    };

export function createProcessorAbort(processorId: string): ProcessorContext["abort"] {
  return (reason = "Aborted by processor", options: TripWireOptions = {}) => {
    throw new TripWire(reason, options, processorId);
  };
}

async function notifyViolation(processor: BrainProcessor, err: TripWire): Promise<void> {
  if (!processor.onViolation) return;
  try {
    await processor.onViolation({
      processorId: err.processorId ?? processor.id,
      message: err.message,
      detail: err.options.metadata,
    });
  } catch {
    // onViolation failures must not mask the TripWire outcome
  }
}

export class ProcessorRunner {
  private readonly processors: BrainProcessor[] = [];

  constructor(initial: readonly BrainProcessor[] = []) {
    for (const p of initial) this.register(p);
  }

  register(processor: BrainProcessor): () => void {
    const existingIdx = this.processors.findIndex((p) => p.id === processor.id);
    if (existingIdx >= 0) {
      this.processors[existingIdx] = processor;
    } else {
      this.processors.push(processor);
    }
    return () => {
      const idx = this.processors.indexOf(processor);
      if (idx >= 0) this.processors.splice(idx, 1);
    };
  }

  list(): readonly BrainProcessor[] {
    return this.processors;
  }

  private async runStage<T>(
    invoke: (processor: BrainProcessor, abortFn: ProcessorContext["abort"]) => Promise<void>,
    readValue: () => T,
    trace?: { stage: ProcessorStage; ctx: Omit<ProcessorContext, "abort"> },
  ): Promise<ProcessorRunOutcome<T>> {
    for (const processor of this.processors) {
      // Per-processor timing is a `verbose`-only span (bounded, no-op when disabled).
      const span = trace
        ? beginTraceSpan(
            `brain.proc.${trace.stage}.${processor.id}`,
            resolveTraceContext(trace.ctx.sessionId, { runId: trace.ctx.runId }, "verbose"),
          )
        : undefined;
      try {
        await invoke(processor, createProcessorAbort(processor.id));
        span?.end();
      } catch (err) {
        span?.end(err instanceof TripWire ? { aborted: true } : undefined);
        if (isTripWire(err)) {
          await notifyViolation(processor, err);
          return {
            aborted: true,
            reason: err.message,
            retry: Boolean(err.options?.retry),
            processorId: err.processorId ?? processor.id,
            metadata: err.options?.metadata,
          };
        }
        // A crashing processor or a storage error must never kill the user's turn.
        // Record it, skip this processor, and let the remaining pipeline run.
        recordBrainEvent("error", `Brain processor failed and was skipped: ${processor.id}`, {
          sessionId: trace?.ctx.sessionId,
          data: { stage: trace?.stage, error: err instanceof Error ? err.message : String(err) },
        });

      }
    }
    return { aborted: false, value: readValue() };
  }

  runProcessInput(
    baseCtx: Omit<ProcessorContext, "abort">,
    input: { systemPrompt: string; prompt: string; messages: AgentMessage[] },
  ): Promise<ProcessorRunOutcome<{ systemPrompt: string; messages: AgentMessage[] }>> {
    let systemPrompt = input.systemPrompt;
    let messages = input.messages;
    return this.runStage(
      async (processor, abort) => {
        if (!processor.processInput) return;
        const res = await processor.processInput({
          ...baseCtx,
          abort,
          systemPrompt,
          prompt: input.prompt,
          messages,
        });
        if (res?.systemPrompt !== undefined) systemPrompt = res.systemPrompt;
        if (res?.messages !== undefined) messages = res.messages;
      },
      () => ({ systemPrompt, messages }),
      { stage: "processInput", ctx: baseCtx },
    );
  }

  runProcessInputStep(
    baseCtx: Omit<ProcessorContext, "abort">,
    input: { messages: AgentMessage[]; stepIndex: number },
  ): Promise<ProcessorRunOutcome<{ messages: AgentMessage[] }>> {
    let messages = input.messages;
    return this.runStage(
      async (processor, abort) => {
        if (!processor.processInputStep) return;
        const res = await processor.processInputStep({
          ...baseCtx,
          abort,
          messages,
          stepIndex: input.stepIndex,
        });
        if (res?.messages !== undefined) messages = res.messages;
      },
      () => ({ messages }),
      { stage: "processInputStep", ctx: baseCtx },
    );
  }

  runProcessOutputStep(
    baseCtx: Omit<ProcessorContext, "abort">,
    input: { assistantMessage: AgentMessage; toolResultCount: number; stepIndex: number },
  ): Promise<ProcessorRunOutcome<void>> {
    return this.runStage(
      async (processor, abort) => {
        if (!processor.processOutputStep) return;
        await processor.processOutputStep({
          ...baseCtx,
          abort,
          assistantMessage: input.assistantMessage,
          toolResultCount: input.toolResultCount,
          stepIndex: input.stepIndex,
        });
      },
      () => undefined,
      { stage: "processOutputStep", ctx: baseCtx },
    );
  }

  runProcessOutputResult(
    baseCtx: Omit<ProcessorContext, "abort">,
    input: { messages: AgentMessage[]; finalText: string },
  ): Promise<ProcessorRunOutcome<void>> {
    return this.runStage(
      async (processor, abort) => {
        if (!processor.processOutputResult) return;
        await processor.processOutputResult({
          ...baseCtx,
          abort,
          messages: input.messages,
          finalText: input.finalText,
        });
      },
      () => undefined,
      { stage: "processOutputResult", ctx: baseCtx },
    );
  }
}

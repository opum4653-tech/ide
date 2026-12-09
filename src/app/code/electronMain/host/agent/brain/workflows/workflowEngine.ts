/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/workflows/workflow.ts` and `run-journal.ts`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import {
  diffState,
  isWorkflowCheckpointDue,
  type BrainWorkflowEntryInput,
  type WorkflowJournalStore,
} from "@app/storage";
import {
  WorkflowSuspendSignal,
  type BrainWorkflowStep,
  type StoredStepEntry,
  type WorkflowExecutionResult,
} from "./workflowTypes";

type WorkflowNode<TState extends Record<string, unknown>> =
  | { kind: "step"; step: BrainWorkflowStep<any, any, TState, any> }
  | { kind: "parallel"; steps: readonly BrainWorkflowStep<any, any, TState, any>[] }
  | {
      kind: "branch";
      id: string;
      cases: readonly {
        when: (ctx: { state: TState; inputData: unknown }) => boolean | Promise<boolean>;
        step: BrainWorkflowStep<any, any, TState, any>;
      }[];
    }
  | {
      kind: "dowhile";
      id: string;
      step: BrainWorkflowStep<any, any, TState, any>;
      condition: (ctx: { state: TState; output: unknown; iteration: number }) => boolean | Promise<boolean>;
      maxIterations?: number;
    };

export function createWorkflowStep<
  TInput = any,
  TOutput = any,
  TState extends Record<string, unknown> = Record<string, unknown>,
  TResume = any,
>(spec: BrainWorkflowStep<TInput, TOutput, TState, TResume>): BrainWorkflowStep<TInput, TOutput, TState, TResume> {
  return spec;
}

class SuspendedError extends Error {
  constructor(
    readonly stepId: string,
    readonly payload: unknown,
  ) {
    super(`Workflow suspended at step ${stepId}`);
    this.name = "SuspendedError";
  }
}

export class DurableWorkflow<
  TInput = any,
  TOutput = any,
  TState extends Record<string, unknown> = Record<string, unknown>,
> {
  private readonly nodes: WorkflowNode<TState>[] = [];

  constructor(
    public readonly id: string,
    private readonly journal?: WorkflowJournalStore,
  ) {}

  then<TNext>(step: BrainWorkflowStep<any, TNext, TState, any>): DurableWorkflow<TInput, TNext, TState> {
    this.nodes.push({ kind: "step", step });
    return this as unknown as DurableWorkflow<TInput, TNext, TState>;
  }

  parallel(steps: readonly BrainWorkflowStep<any, any, TState, any>[]): this {
    this.nodes.push({ kind: "parallel", steps });
    return this;
  }

  branch(
    id: string,
    cases: readonly {
      when: (ctx: { state: TState; inputData: unknown }) => boolean | Promise<boolean>;
      step: BrainWorkflowStep<any, any, TState, any>;
    }[],
  ): this {
    this.nodes.push({ kind: "branch", id, cases });
    return this;
  }

  dowhile(
    id: string,
    step: BrainWorkflowStep<any, any, TState, any>,
    condition: (ctx: { state: TState; output: unknown; iteration: number }) => boolean | Promise<boolean>,
    maxIterations = 50,
  ): this {
    this.nodes.push({ kind: "dowhile", id, step, condition, maxIterations });
    return this;
  }

  async start(options: {
    runId?: string;
    threadId?: string;
    resourceId?: string;
    inputData: TInput;
    initialState?: TState;
    signal?: AbortSignal;
  }): Promise<WorkflowExecutionResult<TOutput, TState>> {
    const runId = options.runId ?? randomUUID();
    const state = structuredClone(options.initialState ?? ({} as TState));
    const steps: Record<string, StoredStepEntry> = {};

    let generation = 1;
    if (this.journal) {
      const header = await this.journal.createOrUpdateRun({
        runId,
        workflowName: this.id,
        threadId: options.threadId,
        resourceId: options.resourceId,
        status: "running",
        initialState: state,
        metadata: { inputData: options.inputData },
      });
      generation = header.runGeneration;
    }

    return this.executeNodes({
      runId,
      generation,
      inputData: options.inputData,
      state,
      steps,
      signal: options.signal,
    });
  }

  async resume(options: {
    runId: string;
    stepId?: string;
    resumeData?: unknown;
    signal?: AbortSignal;
  }): Promise<WorkflowExecutionResult<TOutput, TState>> {
    if (!this.journal) {
      throw new Error("Cannot resume workflow without a WorkflowJournalStore.");
    }
    const stored = this.journal.loadRun(options.runId);
    if (!stored) {
      throw new Error(`Workflow run not found: ${options.runId}`);
    }
    const claimed = await this.journal.claimNextGeneration(options.runId);
    if (!claimed) {
      throw new Error(`Failed to claim run generation for ${options.runId}`);
    }
    await this.journal.createOrUpdateRun({
      runId: options.runId,
      workflowName: this.id,
      status: "running",
    });

    const inputData = stored.metadata.inputData as TInput;
    const state = structuredClone(stored.state) as TState;
    const steps = structuredClone(stored.steps) as Record<string, StoredStepEntry>;
    const targetStepId = options.stepId ?? stored.activeStepId;

    return this.executeNodes({
      runId: options.runId,
      generation: claimed.runGeneration,
      inputData,
      state,
      steps,
      resumeTargetStepId: targetStepId,
      resumeData: options.resumeData,
      signal: options.signal,
    });
  }

  private async executeNodes(ctx: {
    runId: string;
    generation: number;
    inputData: unknown;
    state: TState;
    steps: Record<string, StoredStepEntry>;
    resumeTargetStepId?: string;
    resumeData?: unknown;
    signal?: AbortSignal;
  }): Promise<WorkflowExecutionResult<TOutput, TState>> {
    let currentInput: unknown = ctx.inputData;
    let persistedState: Record<string, unknown> = structuredClone(ctx.state);

    const persistStateAndSteps = async (
      status: "running" | "suspended" | "success" | "failed",
      activeStepId: string | null,
      stepEntries: BrainWorkflowEntryInput[],
    ): Promise<void> => {
      if (!this.journal) return;
      const entries: BrainWorkflowEntryInput[] = [...stepEntries];
      const ops = diffState(persistedState, ctx.state);
      if (ops.length > 0) {
        const currentHeader = this.journal.getRunHeader(ctx.runId);
        if (currentHeader && isWorkflowCheckpointDue(currentHeader)) {
          entries.push({ kind: "state", state: structuredClone(ctx.state) });
        } else {
          entries.push({ kind: "state-patch", ops });
        }
        persistedState = structuredClone(ctx.state);
      }
      await this.journal.appendEntries({
        runId: ctx.runId,
        expectedGeneration: ctx.generation,
        status,
        activeStepId,
        entries,
      });
    };

    const runStep = async (
      step: BrainWorkflowStep<any, any, TState, any>,
      inputVal: unknown,
    ): Promise<unknown> => {
      if (ctx.signal?.aborted) {
        throw new Error("Workflow execution aborted");
      }
      const existing = ctx.steps[step.id];
      const isTargetResume = ctx.resumeTargetStepId === step.id;
      if (existing?.status === "success" && !isTargetResume) {
        return existing.output;
      }

      const startedAt = existing?.startedAt ?? Date.now();
      const resumedAt = isTargetResume ? Date.now() : undefined;
      const stepInput = isTargetResume && existing?.status === "suspended" ? ctx.inputData : inputVal;

      const setState = (patch: Partial<TState> | ((prev: TState) => TState)) => {
        const next = typeof patch === "function" ? patch(ctx.state) : { ...ctx.state, ...patch };
        for (const key of Object.keys(ctx.state)) {
          if (!Object.hasOwn(next, key)) delete ctx.state[key];
        }
        Object.assign(ctx.state, next);
      };

      const suspend = <TSuspend>(payload: TSuspend): never => {
        throw new WorkflowSuspendSignal(payload);
      };

      try {
        const output = await step.execute({
          runId: ctx.runId,
          stepId: step.id,
          inputData: stepInput,
          resumeData: isTargetResume ? ctx.resumeData : undefined,
          state: ctx.state,
          setState,
          getStepResult: <T>(id: string) => ctx.steps[id]?.output as T | undefined,
          suspend,
          signal: ctx.signal,
        });
        if (isTargetResume) ctx.resumeTargetStepId = undefined;

        const entry: StoredStepEntry = {
          status: "success",
          output,
          startedAt,
          endedAt: Date.now(),
          ...(resumedAt ? { resumedAt } : {}),
        };
        ctx.steps[step.id] = entry;
        await persistStateAndSteps("running", step.id, [{ kind: "step", stepId: step.id, result: entry }]);
        return output;
      } catch (err) {
        if (err instanceof WorkflowSuspendSignal) {
          const entry: StoredStepEntry = {
            status: "suspended",
            suspendPayload: err.payload,
            startedAt,
            suspendedAt: Date.now(),
          };
          ctx.steps[step.id] = entry;
          await persistStateAndSteps("suspended", step.id, [{ kind: "step", stepId: step.id, result: entry }]);
          throw new SuspendedError(step.id, err.payload);
        }

        const msg = err instanceof Error ? err.message : String(err);
        const entry: StoredStepEntry = {
          status: "failed",
          error: msg,
          startedAt,
          endedAt: Date.now(),
        };
        ctx.steps[step.id] = entry;
        await persistStateAndSteps("failed", step.id, [{ kind: "step", stepId: step.id, result: entry }]);
        throw Object.assign(err instanceof Error ? err : new Error(msg), { failedStepId: step.id });
      }
    };

    try {
      for (const node of this.nodes) {
        if (node.kind === "step") {
          currentInput = await runStep(node.step, currentInput);
        } else if (node.kind === "parallel") {
          const outputs = await Promise.all(node.steps.map((s) => runStep(s, currentInput)));
          const map: Record<string, unknown> = {};
          node.steps.forEach((s, idx) => {
            map[s.id] = outputs[idx];
          });
          currentInput = map;
        } else if (node.kind === "branch") {
          const matched: Array<BrainWorkflowStep<any, any, TState, any>> = [];
          for (const c of node.cases) {
            if (await c.when({ state: ctx.state, inputData: currentInput })) {
              matched.push(c.step);
            }
          }
          if (matched.length === 1) {
            currentInput = await runStep(matched[0]!, currentInput);
          } else if (matched.length > 1) {
            const outputs = await Promise.all(matched.map((s) => runStep(s, currentInput)));
            currentInput = Object.fromEntries(matched.map((s, idx) => [s.id, outputs[idx]]));
          }
        } else if (node.kind === "dowhile") {
          const loopKey = `loop:${node.id}`;
          const completedLoop = ctx.steps[loopKey];
          if (completedLoop?.status === "success" && ctx.resumeTargetStepId !== node.step.id) {
            currentInput = completedLoop.output;
          } else {
            let iteration = 0;
            const maxIter = node.maxIterations ?? 50;
            let keepGoing = true;
            while (keepGoing && iteration < maxIter) {
              if (iteration > 0 && ctx.steps[node.step.id]?.status === "success") {
                delete ctx.steps[node.step.id];
              }
              currentInput = await runStep(node.step, currentInput);
              iteration += 1;
              keepGoing = await node.condition({ state: ctx.state, output: currentInput, iteration });
            }
            const loopEntry: StoredStepEntry = {
              status: "success",
              output: currentInput,
              startedAt: Date.now(),
              endedAt: Date.now(),
            };
            ctx.steps[loopKey] = loopEntry;
            await persistStateAndSteps("running", node.step.id, [{ kind: "step", stepId: loopKey, result: loopEntry }]);
          }
        }
      }

      await persistStateAndSteps("success", null, []);
      return {
        status: "success",
        runId: ctx.runId,
        result: currentInput as TOutput,
        state: ctx.state,
        steps: ctx.steps,
      };
    } catch (err) {
      if (err instanceof SuspendedError) {
        return {
          status: "suspended",
          runId: ctx.runId,
          suspendedStepId: err.stepId,
          suspendPayload: err.payload,
          state: ctx.state,
          steps: ctx.steps,
        };
      }
      const failedStepId = (err as { failedStepId?: string }).failedStepId;
      return {
        status: "failed",
        runId: ctx.runId,
        ...(failedStepId ? { failedStepId } : {}),
        error: err instanceof Error ? err.message : String(err),
        state: ctx.state,
        steps: ctx.steps,
      };
    }
  }
}

export function createDurableWorkflow<
  TInput = any,
  TState extends Record<string, unknown> = Record<string, unknown>,
>(id: string, journal?: WorkflowJournalStore): DurableWorkflow<TInput, TInput, TState> {
  return new DurableWorkflow<TInput, TInput, TState>(id, journal);
}

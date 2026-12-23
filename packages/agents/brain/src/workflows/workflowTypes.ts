/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/workflows/types.ts`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

export type WorkflowStepStatus = "running" | "success" | "suspended" | "failed";

export interface StoredStepEntry<TOutput = unknown, TSuspend = unknown, TResume = unknown> {
  status: WorkflowStepStatus;
  output?: TOutput;
  suspendPayload?: TSuspend;
  resumeData?: TResume;
  error?: string;
  startedAt: number;
  endedAt?: number;
  suspendedAt?: number;
  resumedAt?: number;
}

export class WorkflowSuspendSignal<TSuspend = unknown> {
  constructor(public readonly payload: TSuspend) {}
}

export interface WorkflowStepExecuteContext<
  TInput = unknown,
  TState extends Record<string, unknown> = Record<string, unknown>,
  TResume = unknown,
> {
  runId: string;
  stepId: string;
  inputData: TInput;
  resumeData?: TResume;
  state: TState;
  setState: (patch: Partial<TState> | ((prev: TState) => TState)) => void;
  getStepResult: <T = unknown>(stepId: string) => T | undefined;
  suspend: <TSuspend = unknown>(payload: TSuspend) => never;
  signal?: AbortSignal;
}

export interface BrainWorkflowStep<
  TInput = any,
  TOutput = any,
  TState extends Record<string, unknown> = Record<string, unknown>,
  TResume = any,
> {
  readonly id: string;
  readonly description?: string;
  execute: (ctx: WorkflowStepExecuteContext<TInput, TState, TResume>) => Promise<TOutput> | TOutput;
}

export type WorkflowExecutionResult<TOutput = unknown, TState = Record<string, unknown>> =
  | {
      status: "success";
      runId: string;
      result: TOutput;
      state: TState;
      steps: Record<string, StoredStepEntry>;
    }
  | {
      status: "suspended";
      runId: string;
      suspendedStepId: string;
      suspendPayload: unknown;
      state: TState;
      steps: Record<string, StoredStepEntry>;
    }
  | {
      status: "failed";
      runId: string;
      failedStepId?: string;
      error: string;
      state: TState;
      steps: Record<string, StoredStepEntry>;
    };

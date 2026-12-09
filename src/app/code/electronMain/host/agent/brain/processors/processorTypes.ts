/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/processors/index.ts`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { BrainSignalCategory } from "@app/storage";
import type { TripWireOptions } from "./tripWire";
import type { SignalLane } from "../signals/signalLane";

export interface ProcessorViolation {
  processorId: string;
  message: string;
  detail?: unknown;
}

export interface ProcessorContext<TMetadata = unknown> {
  sessionId: string;
  threadId: string;
  cwd: string;
  runId: string;
  retryCount: number;
  signalLane?: SignalLane;
  abort: (reason?: string, options?: TripWireOptions<TMetadata>) => never;
  sendSignal?: (input: {
    category: BrainSignalCategory;
    cacheKey?: string;
    transient?: boolean;
    tagName?: string;
    contents: string;
    metadata?: Record<string, unknown>;
  }) => Promise<void>;
  state: Record<string, unknown>;
  abortSignal?: AbortSignal;
}

export interface ProcessInputArgs<TMetadata = unknown> extends ProcessorContext<TMetadata> {
  systemPrompt: string;
  prompt: string;
  messages: AgentMessage[];
}

export interface ProcessInputResult {
  systemPrompt?: string;
  messages?: AgentMessage[];
}

export interface ProcessInputStepArgs<TMetadata = unknown> extends ProcessorContext<TMetadata> {
  messages: AgentMessage[];
  stepIndex: number;
}

export interface ProcessInputStepResult {
  messages?: AgentMessage[];
}

export interface ProcessOutputStepArgs<TMetadata = unknown> extends ProcessorContext<TMetadata> {
  assistantMessage: AgentMessage;
  toolResultCount: number;
  stepIndex: number;
}

export interface ProcessOutputResultArgs<TMetadata = unknown> extends ProcessorContext<TMetadata> {
  messages: AgentMessage[];
  finalText: string;
}

export interface BrainProcessor<TMetadata = unknown> {
  readonly id: string;
  readonly name?: string;
  processInput?(
    args: ProcessInputArgs<TMetadata>,
  ): Promise<ProcessInputResult | void> | ProcessInputResult | void;
  processInputStep?(
    args: ProcessInputStepArgs<TMetadata>,
  ): Promise<ProcessInputStepResult | void> | ProcessInputStepResult | void;
  processOutputStep?(args: ProcessOutputStepArgs<TMetadata>): Promise<void> | void;
  processOutputResult?(args: ProcessOutputResultArgs<TMetadata>): Promise<void> | void;
  onViolation?(violation: ProcessorViolation): Promise<void> | void;
}

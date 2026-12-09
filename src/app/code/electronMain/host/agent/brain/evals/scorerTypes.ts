/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/evals/types.ts`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import type { AgentMessage } from "@earendil-works/pi-agent-core";

export interface BrainScorerInput {
  sessionId: string;
  threadId: string;
  cwd: string;
  runId?: string;
  objective?: string;
  lastAssistantText: string;
  messages: readonly AgentMessage[];
}

export interface BrainScorerResult {
  scorerId: string;
  score: number;
  passed: boolean;
  waiting?: boolean;
  reason?: string;
  metadata?: Record<string, unknown>;
}

export interface BrainScorer {
  readonly id: string;
  readonly description?: string;
  evaluate: (input: BrainScorerInput) => Promise<BrainScorerResult> | BrainScorerResult;
}

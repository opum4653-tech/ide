/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/agent-controller/types.ts` and `agent/goal/`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

export type BrainAgentMode = "build" | "plan" | "explore";

export type AutoModeStrategy = "balanced" | "cost" | "speed" | "quality";

export type BrainGoalStatus = "active" | "paused" | "done";

export interface BrainGoalRecord {
  id: string;
  objective: string;
  status: BrainGoalStatus;
  runsUsed: number;
  maxRuns: number;
  activeDurationMs: number;
  judgeModelId?: string;
  prompt?: string;
  pausedReason?: string;
  startedAt: number;
  updatedAt: number;
}

export interface BrainGoalView {
  id: string;
  objective: string;
  status: BrainGoalStatus;
  turnsUsed: number;
  maxTurns: number;
  activeDurationMs: number;
  pausedReason?: string;
  startedAt: string;
}

export interface BrainOmProgress {
  scopeKey: string;
  generationCount: number;
  pendingTokens: number;
  bufferedChunks: number;
  activeObservationTokens: number;
  isObserving: boolean;
  isReflecting: boolean;
  isBuffering: boolean;
  lastObservedAt?: string;
}

export interface BrainWorkingMemory {
  projectOverview?: string;
  activeFocus?: string;
  editedFiles: string[];
  exploredFiles?: string[];
  discoveries?: string[];
  decisions?: string[];
  completedWork?: string[];
  recentVerifications: Array<{
    tool: string;
    target?: string;
    ok: boolean;
    summary?: string;
    at: number;
  }>;
  recentFailures: Array<{
    tool: string;
    summary: string;
    at: number;
  }>;
  notes: string[];
}

export type BrainSignalKind = "user" | "state" | "reactive" | "notification";

export interface BrainSignalEnvelope {
  id?: string;
  threadId: string;
  category: BrainSignalKind;
  cacheKey?: string;
  transient?: boolean;
  tagName?: string;
  contents: string;
  metadata?: Record<string, unknown>;
}

export interface BrainWorkflowSummary {
  runId: string;
  workflowName: string;
  threadId?: string;
  status: "pending" | "running" | "suspended" | "success" | "failed" | "canceled";
  activeStepId?: string;
  updatedAt: string;
}

export type BrainTaskStatus = "pending" | "in_progress" | "completed";

export interface BrainTaskNode {
  id: string;
  content: string;
  activeForm: string;
  status: BrainTaskStatus;
  blockedBy: string[];
  /** Team member who owns this task (optional; single-agent tasks have no owner). */
  owner?: string;
  /** Team scope id when the task belongs to an Agent Team (optional). */
  teamId?: string;
}

export type ToolSecurityRisk = "unknown" | "low" | "medium" | "high";

export interface ToolActionSummaryMeta {
  actionSummary?: string;
  securityRisk?: ToolSecurityRisk;
  securityReason?: string;
}

export interface CriticGateVerdict {
  score: number;
  passed: boolean;
  reason?: string;
  missingChecks: string[];
  turnId?: string;
  evaluatedAt: number;
}

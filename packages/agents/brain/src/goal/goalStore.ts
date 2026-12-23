/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/agent/goal/objective.ts`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import type { ThreadStateEntry, ThreadStateStore } from "@app/storage";
import type { BrainGoalRecord, BrainGoalView } from "../../../../../src/app/platform/agent/common/brainTypes";
import { getWindowCoherenceBus, runWithRevisionCasRetry } from "../memory/windowCoherence";

export const GOAL_SLOT_KEY = "goal";
export const DEFAULT_GOAL_MAX_RUNS = 50;
export const GOAL_SCORE_WAITING = 0.5;
export const GOAL_SCORER_ID = "goal-scorer";

export function formatGoalBudgetPausedReason(maxRuns: number): string {
  return `Ran out of evaluation budget (${maxRuns} runs) before reaching the goal — raise maxRuns to resume.`;
}

export function toGoalView(record: BrainGoalRecord): BrainGoalView {
  return {
    id: record.id,
    objective: record.objective,
    status: record.status,
    turnsUsed: record.runsUsed,
    maxTurns: record.maxRuns,
    activeDurationMs: record.activeDurationMs,
    ...(record.pausedReason ? { pausedReason: record.pausedReason } : {}),
    startedAt: new Date(record.startedAt).toISOString(),
  };
}

export type GoalStoreChangeEvent =
  | { kind: "updated"; threadId: string; goal: BrainGoalRecord }
  | { kind: "cleared"; threadId: string };

export class DurableGoalStore {
  private readonly listeners = new Set<(event: GoalStoreChangeEvent) => void>();

  constructor(
    private readonly threadStore: ThreadStateStore,
    private readonly now: () => number = () => Date.now(),
  ) {}

  onChange(listener: (event: GoalStoreChangeEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(event: GoalStoreChangeEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Isolate observer failures from durable goal state persistence
      }
    }
  }

  getEntry(threadId: string): ThreadStateEntry<BrainGoalRecord> | undefined {
    return this.threadStore.getState<BrainGoalRecord>(threadId, GOAL_SLOT_KEY);
  }

  getObjective(threadId: string): BrainGoalRecord | undefined {
    return this.getEntry(threadId)?.value;
  }

  listObjectives(): Array<{ threadId: string; goal: BrainGoalRecord }> {
    return this.threadStore
      .listBySlot<BrainGoalRecord>(GOAL_SLOT_KEY)
      .map((entry) => ({ threadId: entry.threadId, goal: entry.value }));
  }

  async setObjective(
    threadId: string,
    input: {
      objective: string;
      maxRuns?: number;
      judgeModelId?: string;
      prompt?: string;
    },
  ): Promise<ThreadStateEntry<BrainGoalRecord>> {
    const objective = input.objective.trim();
    if (!objective) throw new Error("Goal objective must be non-empty.");
    const maxRuns =
      Number.isSafeInteger(input.maxRuns) && (input.maxRuns ?? 0) > 0
        ? (input.maxRuns as number)
        : DEFAULT_GOAL_MAX_RUNS;
    const now = this.now();
    const record: BrainGoalRecord = {
      id: randomUUID(),
      objective,
      status: "active",
      runsUsed: 0,
      maxRuns,
      activeDurationMs: 0,
      ...(input.judgeModelId ? { judgeModelId: input.judgeModelId } : {}),
      ...(input.prompt ? { prompt: input.prompt } : {}),
      startedAt: now,
      updatedAt: now,
    };
    const saved = await this.threadStore.setState(threadId, GOAL_SLOT_KEY, record);
    getWindowCoherenceBus().publish(threadId, GOAL_SLOT_KEY, saved.revision);
    this.emit({ kind: "updated", threadId, goal: saved.value });
    return saved;
  }

  private async updateWithCasRetry(
    threadId: string,
    updater: (current: BrainGoalRecord) => BrainGoalRecord,
  ): Promise<BrainGoalRecord | undefined> {
    const saved = await runWithRevisionCasRetry(async () => {
      const entry = this.getEntry(threadId);
      if (!entry) return undefined;
      const updated = updater(entry.value);
      return this.threadStore.setState(threadId, GOAL_SLOT_KEY, updated, entry.revision);
    });
    if (!saved) return undefined;
    getWindowCoherenceBus().publish(threadId, GOAL_SLOT_KEY, saved.revision);
    this.emit({ kind: "updated", threadId, goal: saved.value });
    return saved.value;
  }

  async pauseObjective(threadId: string, reason?: string): Promise<BrainGoalRecord | undefined> {
    return this.updateWithCasRetry(threadId, (current) => ({
      ...current,
      status: "paused",
      ...(reason ? { pausedReason: reason } : {}),
      updatedAt: this.now(),
    }));
  }

  async resumeObjective(
    threadId: string,
    options?: { maxRuns?: number },
  ): Promise<BrainGoalRecord | undefined> {
    return this.updateWithCasRetry(threadId, (current) => {
      const nextMaxRuns =
        options?.maxRuns && Number.isSafeInteger(options.maxRuns) && options.maxRuns > current.runsUsed
          ? options.maxRuns
          : current.maxRuns;
      const updated: BrainGoalRecord = {
        ...current,
        status: "active",
        maxRuns: nextMaxRuns,
        updatedAt: this.now(),
      };
      delete updated.pausedReason;
      return updated;
    });
  }

  async updateObjectiveText(threadId: string, objectiveText: string): Promise<BrainGoalRecord | undefined> {
    const objective = objectiveText.trim();
    if (!objective) throw new Error("Goal objective must be non-empty.");
    return this.updateWithCasRetry(threadId, (current) => ({
      ...current,
      objective,
      updatedAt: this.now(),
    }));
  }

  async completeObjective(threadId: string): Promise<BrainGoalRecord | undefined> {
    return this.updateWithCasRetry(threadId, (current) => {
      const updated: BrainGoalRecord = {
        ...current,
        status: "done",
        updatedAt: this.now(),
      };
      delete updated.pausedReason;
      return updated;
    });
  }

  async updateObjectiveOptions(
    threadId: string,
    patch: { maxRuns?: number; judgeModelId?: string; prompt?: string; activeDurationMs?: number },
  ): Promise<BrainGoalRecord | undefined> {
    return this.updateWithCasRetry(threadId, (current) => ({
      ...current,
      ...(patch.maxRuns !== undefined ? { maxRuns: patch.maxRuns } : {}),
      ...(patch.judgeModelId !== undefined ? { judgeModelId: patch.judgeModelId } : {}),
      ...(patch.prompt !== undefined ? { prompt: patch.prompt } : {}),
      ...(patch.activeDurationMs !== undefined ? { activeDurationMs: patch.activeDurationMs } : {}),
      updatedAt: this.now(),
    }));
  }

  async commitEvaluation(
    threadId: string,
    expectedRevision: number,
    expectedGoalId: string,
    next: BrainGoalRecord,
  ): Promise<{ committed: true; record: BrainGoalRecord } | { committed: false; reason: "superseded" }> {
    const current = this.getEntry(threadId);
    if (!current || current.revision !== expectedRevision || current.value.id !== expectedGoalId) {
      return { committed: false, reason: "superseded" };
    }
    try {
      const saved = await this.threadStore.setState(threadId, GOAL_SLOT_KEY, next, expectedRevision);
      getWindowCoherenceBus().publish(threadId, GOAL_SLOT_KEY, saved.revision);
      this.emit({ kind: "updated", threadId, goal: saved.value });
      return { committed: true, record: saved.value };
    } catch {
      return { committed: false, reason: "superseded" };
    }
  }

  async clearObjective(threadId: string): Promise<boolean> {
    const deleted = await this.threadStore.deleteState(threadId, GOAL_SLOT_KEY);
    if (deleted) {
      const bus = getWindowCoherenceBus();
      bus.publish(threadId, GOAL_SLOT_KEY, bus.knownRevision(threadId, GOAL_SLOT_KEY) + 1);
      this.emit({ kind: "cleared", threadId });
    }
    return deleted;
  }
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/agent/goal/activity.ts`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import type { DurableGoalStore } from "./goalStore";

interface ActiveSegment {
  threadId: string;
  goalId: string;
  startedAt: number;
}

export class GoalActivityTracker {
  private readonly active = new Map<string, ActiveSegment>();

  constructor(
    private readonly store: DurableGoalStore,
    private readonly now: () => number = () => Date.now(),
  ) {}

  begin(threadId: string): void {
    const goal = this.store.getObjective(threadId);
    if (!goal || goal.status !== "active") return;
    if (this.active.has(threadId)) return;
    this.active.set(threadId, {
      threadId,
      goalId: goal.id,
      startedAt: this.now(),
    });
  }

  async stop(threadId: string): Promise<number> {
    const segment = this.active.get(threadId);
    if (!segment) return this.getDurationMs(threadId);
    this.active.delete(threadId);

    const delta = Math.max(0, this.now() - segment.startedAt);
    const goal = this.store.getObjective(threadId);
    if (!goal || goal.id !== segment.goalId) return 0;

    const total = Math.max(0, (goal.activeDurationMs ?? 0) + delta);
    await this.store.updateObjectiveOptions(threadId, { activeDurationMs: total }).catch(() => undefined);
    return total;
  }

  getDurationMs(threadId: string): number {
    const goal = this.store.getObjective(threadId);
    const base = Math.max(0, goal?.activeDurationMs ?? 0);
    const segment = this.active.get(threadId);
    if (!segment || !goal || segment.goalId !== goal.id) return base;
    return base + Math.max(0, this.now() - segment.startedAt);
  }
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/tools/builtin/task-state-processor.ts`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import type { BrainTaskNode } from "../../../../../src/app/platform/agent/common/brainTypes";
import type { TaskGraphStore } from "../workflows/taskGraph";
import type { BrainProcessor, ProcessInputStepArgs } from "./processorTypes";

export const TASK_STATE_SIGNAL_ID = "tasks";
export const DELTA_SNAPSHOT_CAP = 10;

type TaskDeltaOp =
  | { op: "add"; task: BrainTaskNode }
  | { op: "remove"; id: string }
  | { op: "update"; task: BrainTaskNode };

interface ThreadTaskProjection {
  priorTasks: BrainTaskNode[];
  deltasSinceSnapshot: number;
  hasBase: boolean;
}

function lp(value: string): string {
  return `${value.length}:${value}`;
}

function taskFingerprint(t: BrainTaskNode): string {
  return `${lp(t.id)}${lp(t.status)}${lp(t.content)}${lp(t.activeForm)}${lp(t.blockedBy.join(","))}`;
}

export function stableTasksCacheKey(tasks: readonly BrainTaskNode[]): string {
  return `tasks:${tasks.map(taskFingerprint).join("|")}`;
}

export function diffTaskGraph(prior: readonly BrainTaskNode[], current: readonly BrainTaskNode[]): TaskDeltaOp[] {
  const ops: TaskDeltaOp[] = [];
  const priorById = new Map(prior.map((t) => [t.id, t]));
  const currentIds = new Set(current.map((t) => t.id));

  for (const task of current) {
    const before = priorById.get(task.id);
    if (!before) ops.push({ op: "add", task });
    else if (taskFingerprint(before) !== taskFingerprint(task)) ops.push({ op: "update", task });
  }
  for (const task of prior) {
    if (!currentIds.has(task.id)) ops.push({ op: "remove", id: task.id });
  }
  return ops;
}

function renderTaskSnapshot(tasks: readonly BrainTaskNode[]): string {
  if (tasks.length === 0) return "";
  const lines = tasks.map((task) => {
    const icon = task.status === "completed" ? "✓" : task.status === "in_progress" ? "▸" : "○";
    const deps = task.blockedBy.length > 0 ? ` blockedBy=[${task.blockedBy.join(",")}]` : "";
    return `  ${icon} [${task.status}] {id: ${task.id}} ${task.content}${deps}`;
  });
  return `\n${lines.join("\n")}\n`;
}

function renderTaskDelta(ops: readonly TaskDeltaOp[]): string {
  const lines = ops.map((op) => {
    if (op.op === "remove") return `  − removed {id: ${op.id}}`;
    const { task } = op;
    const icon = task.status === "completed" ? "✓" : task.status === "in_progress" ? "▸" : "○";
    const verb = op.op === "add" ? "+" : icon;
    return `  ${verb} {id: ${task.id}} [${task.status}] ${task.content}`;
  });
  return `\n${lines.join("\n")}\n`;
}

export function createTaskStateProcessor(taskStore: TaskGraphStore): BrainProcessor & {
  invalidateSnapshot: (threadId: string) => void;
} {
  const projections = new Map<string, ThreadTaskProjection>();

  return {
    id: "task-state",
    name: "Task Graph State Signal",
    invalidateSnapshot(threadId: string) {
      const existing = projections.get(threadId);
      if (existing) existing.hasBase = false;
    },
    async processInputStep(args: ProcessInputStepArgs) {
      if (!args.signalLane) return undefined;
      const currentTasks = taskStore.getTasks(args.threadId);
      const proj = projections.get(args.threadId) ?? {
        priorTasks: [],
        deltasSinceSnapshot: 0,
        hasBase: false,
      };
      projections.set(args.threadId, proj);

      if (currentTasks.length === 0 && proj.priorTasks.length === 0) {
        return undefined;
      }

      const ops = diffTaskGraph(proj.priorTasks, currentTasks);
      if (ops.length === 0 && proj.hasBase) {
        return undefined;
      }

      const mustSnapshot = !proj.hasBase || proj.deltasSinceSnapshot >= DELTA_SNAPSHOT_CAP;
      const cacheKey = stableTasksCacheKey(currentTasks);

      if (mustSnapshot) {
        await args.signalLane.sendStateSignal({
          threadId: args.threadId,
          stateId: TASK_STATE_SIGNAL_ID,
          cacheKey,
          mode: "snapshot",
          tagName: "currentTaskList",
          contents: renderTaskSnapshot(currentTasks),
          metadata: { value: { tasks: currentTasks } },
        });
        proj.priorTasks = currentTasks.map((t) => ({ ...t, blockedBy: [...t.blockedBy] }));
        proj.deltasSinceSnapshot = 0;
        proj.hasBase = true;
        return undefined;
      }

      await args.signalLane.sendStateSignal({
        threadId: args.threadId,
        stateId: TASK_STATE_SIGNAL_ID,
        cacheKey,
        mode: "delta",
        tagName: "taskListUpdate",
        contents: renderTaskDelta(ops),
        metadata: { value: { tasks: currentTasks }, delta: { ops } },
      });
      proj.priorTasks = currentTasks.map((t) => ({ ...t, blockedBy: [...t.blockedBy] }));
      proj.deltasSinceSnapshot += 1;
      return undefined;
    },
  };
}

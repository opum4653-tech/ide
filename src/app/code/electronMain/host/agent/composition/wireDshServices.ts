/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Context } from "@app/cordis";

import {
  blockGoal,
  clearGoal,
  createGoal,
  dshGoalState,
  editGoal,
  getGoal,
  listFeedbackEntries,
  putFeedbackEntry,
  deleteFeedbackEntry,
  transitionGoal,
  type DshGoalRecord,
  type DshFeedbackEntry,
} from "@app/dsh-core/state";

import type { BrainGoalRecord } from "../../../../../platform/agent/common/brainTypes";
import type { AgentHostState } from "../mainAgent/core/stateShape";
import { getBrainController, type BrainAgentController } from "../brain";
import type { GoalStoreChangeEvent } from "../brain/goal/goalStore";

function resolveDshThreadId(agent: unknown): string {
  if (typeof agent === "string" && agent.trim()) return agent.trim();
  if (agent && typeof agent === "object") {
    const rec = agent as { sessionId?: unknown; id?: unknown };
    if (typeof rec.sessionId === "string" && rec.sessionId.trim()) return rec.sessionId.trim();
    if (typeof rec.id === "string" && rec.id.trim()) return rec.id.trim();
  }
  return "current";
}

export interface WireDshServicesDeps {
  context: Context;
  state: AgentHostState;
  transitionDshGoal?: (
    goal: DshGoalRecord | undefined,
    ref: { id?: string; revision?: number } | undefined,
    phase: "active" | "paused" | "blocked" | "complete",
  ) => DshGoalRecord | undefined;
}

export type { DshGoalRecord, DshFeedbackEntry };

const boundControllers = new WeakSet<object>();
const suppressedThreads = new Set<string>();

function toDshPhase(goal: BrainGoalRecord, existing?: DshGoalRecord): DshGoalRecord["phase"] {
  if (goal.status === "done") return "complete";
  if (goal.status === "paused") {
    if (existing?.phase === "blocked" && goal.pausedReason && existing.blockedReason?.message === goal.pausedReason) {
      return "blocked";
    }
    return "paused";
  }
  return "active";
}

function applyBrainGoalToDshState(threadId: string, goal: BrainGoalRecord): void {
  const existing = dshGoalState.get(threadId);
  const phase = toDshPhase(goal, existing);
  const next: DshGoalRecord = {
    id: existing?.id ?? goal.id,
    revision: (existing?.revision ?? 0) + 1,
    objective: goal.objective,
    phase,
    roundsStarted: goal.runsUsed,
    maxGoalRounds: goal.maxRuns,
    activation: goal.status === "active" ? "armed" : "disarmed",
    ...(phase === "blocked" && goal.pausedReason
      ? { blockedReason: { code: existing?.blockedReason?.code ?? "BRAIN_PAUSED", message: goal.pausedReason } }
      : {}),
  };
  dshGoalState.set(threadId, next);
}

export function bindBrainGoalSync(brain: Pick<BrainAgentController, "goalStore"> | null | undefined): () => void {
  if (!brain || boundControllers.has(brain)) return () => undefined;
  boundControllers.add(brain);

  for (const { threadId, goal } of brain.goalStore.listObjectives()) {
    if (!dshGoalState.has(threadId)) {
      applyBrainGoalToDshState(threadId, goal);
    }
  }

  const unsubscribe = brain.goalStore.onChange((event: GoalStoreChangeEvent) => {
    if (suppressedThreads.has(event.threadId)) return;
    if (event.kind === "cleared") {
      dshGoalState.delete(event.threadId);
      return;
    }
    applyBrainGoalToDshState(event.threadId, event.goal);
  });

  return () => {
    boundControllers.delete(brain);
    unsubscribe();
  };
}

async function withForwardSync(
  threadId: string,
  fn: (brain: BrainAgentController) => Promise<unknown>,
): Promise<void> {
  const brain = getBrainController();
  if (!brain) return;
  bindBrainGoalSync(brain);
  suppressedThreads.add(threadId);
  try {
    await fn(brain);
  } finally {
    suppressedThreads.delete(threadId);
  }
}

export function wireDshServices(deps: WireDshServicesDeps): void {
  const { context } = deps;
  const activeBrain = getBrainController();
  if (activeBrain) bindBrainGoalSync(activeBrain);

  context.provide("dshRemotes", {
    goalsCreate: async (agent: unknown, request: { objective?: string; maxGoalRounds?: number }) => {
      const res = createGoal(agent, "current", request);
      const tid = resolveDshThreadId(agent);
      if (request.objective?.trim()) {
        await withForwardSync(tid, (brain) =>
          brain.goalStore.setObjective(tid, {
            objective: request.objective!.trim(),
            maxRuns: request.maxGoalRounds,
          }),
        ).catch(() => undefined);
      }
      return res;
    },
    goalsGet: async (agent: unknown) => getGoal(agent, "current"),
    goalsEdit: async (agent: unknown, ref: { id?: string; revision?: number }, patch: { objective?: string }) => {
      const res = editGoal(agent, "current", ref, patch);
      const tid = resolveDshThreadId(agent);
      const nextObjective = patch.objective?.trim();
      if (nextObjective) {
        await withForwardSync(tid, async (brain) => {
          const updated = await brain.goalStore.updateObjectiveText(tid, nextObjective);
          if (!updated) {
            await brain.goalStore.setObjective(tid, {
              objective: nextObjective,
              maxRuns: res.maxGoalRounds,
            });
          }
        }).catch(() => undefined);
      }
      return res;
    },
    goalsPause: async (agent: unknown, ref: { id?: string; revision?: number }) => {
      const res = transitionGoal(agent, "current", ref, "paused");
      const tid = resolveDshThreadId(agent);
      await withForwardSync(tid, (brain) => brain.goalStore.pauseObjective(tid)).catch(() => undefined);
      return res;
    },
    goalsResume: async (agent: unknown, ref: { id?: string; revision?: number }) => {
      const res = transitionGoal(agent, "current", ref, "active");
      const tid = resolveDshThreadId(agent);
      await withForwardSync(tid, (brain) => brain.goalStore.resumeObjective(tid)).catch(() => undefined);
      return res;
    },
    goalsComplete: async (agent: unknown, ref: { id?: string; revision?: number }) => {
      const res = transitionGoal(agent, "current", ref, "complete");
      const tid = resolveDshThreadId(agent);
      await withForwardSync(tid, (brain) => brain.goalStore.completeObjective(tid)).catch(() => undefined);
      return res;
    },
    goalsBlocked: async (agent: unknown, ref: { id?: string; revision?: number }, reason: string) => {
      const res = blockGoal(agent, "current", ref, reason);
      const tid = resolveDshThreadId(agent);
      await withForwardSync(tid, (brain) => brain.goalStore.pauseObjective(tid, reason)).catch(() => undefined);
      return res;
    },
    goalsClear: async (agent: unknown, ref: { id?: string; revision?: number }) => {
      const res = clearGoal(agent, "current", ref);
      const tid = resolveDshThreadId(agent);
      await withForwardSync(tid, (brain) => brain.goalStore.clearObjective(tid)).catch(() => undefined);
      return res;
    },
    messageFeedbackList: async (request: { sessionId?: string }) =>
      listFeedbackEntries(request, "current"),
    messageFeedbackPut: async (request: {
      sessionId?: string;
      messageId: string;
      rating: string;
      note?: string;
      ifVersion?: number | null;
    }) => putFeedbackEntry(request, "current"),
    messageFeedbackDelete: async (request: { sessionId?: string; messageId: string; ifVersion?: number | null }) =>
      deleteFeedbackEntry(request, "current"),
  });
}

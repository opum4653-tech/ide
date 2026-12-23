/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/agent/goal/scorer.ts`, `state-processor.ts`, and `loop/shared/steps/goal-core.ts`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import type { BrainOpsStore } from "@app/storage";
import type { BrainGoalRecord } from "../../../../../src/app/platform/agent/common/brainTypes";
import { getWorkingMemorySnapshot } from "../../../../../src/app/code/electronMain/host/context/sessionTracker";
import type { BrainModelInvoker } from "../modelAdapter";
import type { BrainProcessor, ProcessInputStepArgs } from "../processors/processorTypes";
import {
  formatGoalBudgetPausedReason,
  GOAL_SCORE_WAITING,
  GOAL_SCORER_ID,
  type DurableGoalStore,
} from "./goalStore";

export const DEFAULT_GOAL_JUDGE_PROMPT = `You are the goal judge. Your decision directly controls whether the assistant continues working toward the goal.

Given a goal and the assistant's latest response, reason about whether the goal's requirements have been satisfied. Compare what the goal asks for against what the assistant has actually produced. Focus on substance, not phrasing.

Use "done" when the goal is fully achieved.
Use "waiting" when the goal explicitly requires a user checkpoint, user feedback, human verification, human confirmation, or another external event outside the goal-judge loop before the assistant should continue, and the assistant has correctly stopped at that checkpoint.
Use "waiting" when the latest user message asks a question or requests clarification and the latest assistant message answers it; let the user acknowledge the answer or return control before continuing goal work.
Use "continue" when the goal is not done and the assistant should keep working autonomously, including when it asked for input that the goal did not explicitly require.

Return strictly valid JSON: {"decision":"done"|"continue"|"waiting","reason":"concise concrete explanation or next instruction"}`;

export type GoalJudgeDecision = "done" | "continue" | "waiting";

export interface GoalJudgeVerdict {
  decision: GoalJudgeDecision;
  reason: string;
}

export type GoalEvaluationOutcome =
  | { evaluated: false }
  | { evaluated: true; kind: "budgetGuard"; shouldContinue: false; goal: BrainGoalRecord }
  | { evaluated: true; kind: "superseded"; shouldContinue: false }
  | {
      evaluated: true;
      kind: "judged";
      decision: GoalJudgeDecision;
      reason: string;
      shouldContinue: boolean;
      feedbackPrompt?: string;
      goal: BrainGoalRecord;
    };

function lp(value: string): string {
  return `${value.length}:${value}`;
}

export function stableObjectiveCacheKey(record: Pick<BrainGoalRecord, "objective" | "status">): string {
  return `goal:${lp(record.objective)}${lp(record.status)}`;
}

export function parseGoalJudgeVerdict(raw: string): GoalJudgeVerdict {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/i, "").trim();
  try {
    const parsed = JSON.parse(cleaned) as { decision?: unknown; reason?: unknown };
    const d = parsed.decision;
    if (d === "done" || d === "continue" || d === "waiting") {
      return {
        decision: d,
        reason: typeof parsed.reason === "string" && parsed.reason.trim() ? parsed.reason.trim() : d,
      };
    }
  } catch {
    const jsonMatch = cleaned.match(/\{[\s\S]*"decision"[\s\S]*\}/);
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[0]) as { decision?: unknown; reason?: unknown };
        if (parsed.decision === "done" || parsed.decision === "continue" || parsed.decision === "waiting") {
          return {
            decision: parsed.decision,
            reason: typeof parsed.reason === "string" && parsed.reason.trim() ? parsed.reason.trim() : parsed.decision,
          };
        }
      } catch {
        // Fall through to heuristic text inspection
      }
    }
  }

  if (/\bwaiting\b/i.test(cleaned)) {
    return { decision: "waiting", reason: cleaned.slice(0, 400) || "Waiting for user input." };
  }
  if (/\bcontinue\b/i.test(cleaned)) {
    return { decision: "continue", reason: cleaned.slice(0, 400) || "Continue working toward the goal." };
  }
  return { decision: "done", reason: cleaned.slice(0, 400) || "Goal verified complete." };
}

export function createGoalStateProcessor(goalStore: DurableGoalStore): BrainProcessor {
  return {
    id: "brain-goal-state",
    name: "Goal Objective State Signal",
    async processInputStep(args: ProcessInputStepArgs) {
      if (!args.signalLane) return undefined;
      const goal = goalStore.getObjective(args.threadId);
      if (!goal || goal.status !== "active") return undefined;

      await args.signalLane.sendStateSignal({
        threadId: args.threadId,
        stateId: "goal",
        cacheKey: stableObjectiveCacheKey(goal),
        mode: "snapshot",
        tagName: "currentObjective",
        contents: goal.objective,
        metadata: { goalId: goal.id, status: goal.status },
      });
      return undefined;
    },
  };
}

export class GoalJudgeRunner {
  constructor(
    private readonly goalStore: DurableGoalStore,
    private readonly modelInvoker?: BrainModelInvoker,
    private readonly opsStore?: BrainOpsStore,
  ) {}

  async evaluateTurn(input: {
    sessionId: string;
    threadId: string;
    cwd: string;
    lastAssistantText: string;
    lastUserMessage?: string;
    signal?: AbortSignal;
  }): Promise<GoalEvaluationOutcome> {
    const entry = this.goalStore.getEntry(input.threadId);
    if (!entry || entry.value.status !== "active") {
      return { evaluated: false };
    }

    const record = entry.value;
    if (record.runsUsed >= record.maxRuns) {
      const pausedReason = formatGoalBudgetPausedReason(record.maxRuns);
      const next: BrainGoalRecord = {
        ...record,
        status: "paused",
        pausedReason,
        updatedAt: Date.now(),
      };
      const commit = await this.goalStore.commitEvaluation(input.threadId, entry.revision, record.id, next);
      if (!commit.committed) return { evaluated: true, kind: "superseded", shouldContinue: false };
      return { evaluated: true, kind: "budgetGuard", shouldContinue: false, goal: commit.record };
    }

    if (!this.modelInvoker) {
      return { evaluated: false };
    }

    const mem = getWorkingMemorySnapshot(input.cwd);
    const evidenceLines: string[] = [];
    if (mem.editedFiles.length > 0) evidenceLines.push(`Edited files: ${mem.editedFiles.slice(-12).join(", ")}`);
    if (mem.verifications.length > 0) {
      const lastV = mem.verifications[mem.verifications.length - 1]!;
      evidenceLines.push(`Last verification (${lastV.tool}): ${lastV.ok ? "PASS" : "FAIL"} ${lastV.summary ?? ""}`);
    }
    if (mem.recentFailures.length > 0) {
      const lastF = mem.recentFailures[mem.recentFailures.length - 1]!;
      evidenceLines.push(`Recent failure (${lastF.tool}): ${lastF.summary}`);
    }

    const userPrompt = [
      `Goal Objective: ${record.objective}`,
      `Evaluation attempt: ${record.runsUsed + 1} of ${record.maxRuns}`,
      input.lastUserMessage ? `Latest user message:\n${input.lastUserMessage.slice(0, 1500)}` : "",
      `Assistant latest response:\n${input.lastAssistantText.slice(0, 4000)}`,
      evidenceLines.length > 0 ? `Workspace evidence:\n${evidenceLines.join("\n")}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    let verdict: GoalJudgeVerdict;
    try {
      const raw = await this.modelInvoker({
        systemPrompt: record.prompt?.trim() || DEFAULT_GOAL_JUDGE_PROMPT,
        userPrompt,
        role: "coordinator",
        reasoningEffort: "low",
        modelSpec: record.judgeModelId,
        signal: input.signal,
      });
      verdict = parseGoalJudgeVerdict(raw);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      const paused: BrainGoalRecord = {
        ...record,
        status: "paused",
        pausedReason: `Goal judge failed: ${errMsg}`,
        updatedAt: Date.now(),
      };
      const commit = await this.goalStore.commitEvaluation(input.threadId, entry.revision, record.id, paused);
      if (!commit.committed) return { evaluated: true, kind: "superseded", shouldContinue: false };
      return {
        evaluated: true,
        kind: "judged",
        decision: "waiting",
        reason: paused.pausedReason!,
        shouldContinue: false,
        goal: commit.record,
      };
    }

    const nextRunsUsed = record.runsUsed + 1;
    const scoreValue = verdict.decision === "done" ? 1 : verdict.decision === "waiting" ? GOAL_SCORE_WAITING : 0;
    const hitBudgetOnContinue = verdict.decision === "continue" && nextRunsUsed >= record.maxRuns;
    const nextStatus =
      verdict.decision === "done"
        ? "done"
        : hitBudgetOnContinue
          ? "paused"
          : "active";

    const nextRecord: BrainGoalRecord = {
      ...record,
      runsUsed: nextRunsUsed,
      status: nextStatus,
      ...(hitBudgetOnContinue ? { pausedReason: formatGoalBudgetPausedReason(record.maxRuns) } : {}),
      updatedAt: Date.now(),
    };

    const commit = await this.goalStore.commitEvaluation(input.threadId, entry.revision, record.id, nextRecord);
    if (!commit.committed) {
      return { evaluated: true, kind: "superseded", shouldContinue: false };
    }

    await this.opsStore
      ?.recordScore({
        scorerId: GOAL_SCORER_ID,
        sessionId: input.sessionId,
        threadId: input.threadId,
        score: scoreValue,
        passed: verdict.decision === "done",
        reason: verdict.reason,
        metadata: { goalId: record.id, decision: verdict.decision, runsUsed: nextRunsUsed },
      })
      .catch(() => undefined);

    const shouldContinue = verdict.decision === "continue" && !hitBudgetOnContinue;
    return {
      evaluated: true,
      kind: "judged",
      decision: verdict.decision,
      reason: verdict.reason,
      shouldContinue,
      ...(shouldContinue
        ? {
            feedbackPrompt: `<goalJudgeFeedback attempt="${nextRunsUsed}/${record.maxRuns}">\nObjective: ${record.objective}\nNext instruction: ${verdict.reason}\n</goalJudgeFeedback>`,
          }
        : {}),
      goal: commit.record,
    };
  }
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`mastracode/sdk/src/tools/submit-plan.ts` & `goal-manager.ts`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import type { BrainGoalRecord } from "../../../../../src/app/platform/agent/common/brainTypes";
import type { DurableGoalStore } from "../goal/goalStore";
import type { SignalLane } from "../signals/signalLane";

export interface PlanApprovalInput {
  threadId: string;
  planTitle?: string;
  planText: string;
  startAsGoal?: boolean;
  maxRuns?: number;
}

export class PlanApprovalBridge {
  constructor(
    private readonly goalStore: DurableGoalStore,
    private readonly signalLane: SignalLane,
  ) {}

  async onPlanApproved(input: PlanApprovalInput): Promise<{ goal?: BrainGoalRecord }> {
    const cleanPlan = input.planText.trim();
    if (!cleanPlan) {
      throw new Error("Approved plan text cannot be empty.");
    }

    let goal: BrainGoalRecord | undefined;
    if (input.startAsGoal !== false) {
      const titleLine = input.planTitle?.trim() || cleanPlan.split(/\r?\n/u)[0]?.replace(/^#+\s*/, "").trim() || "Execute approved plan";
      const objective = `Execute the approved plan (${titleLine}):\n\n${cleanPlan.slice(0, 3000)}`;
      const entry = await this.goalStore.setObjective(input.threadId, {
        objective,
        maxRuns: input.maxRuns,
      });
      goal = entry.value;
    }

    await this.signalLane.sendSignal({
      threadId: input.threadId,
      category: "reactive",
      transient: false,
      tagName: "planApproved",
      contents: `The user approved the implementation plan${goal ? " and activated it as a durable goal" : ""}. Proceed with implementation and verification.\n\n${cleanPlan.slice(0, 3000)}`,
      metadata: { ...(goal ? { goalId: goal.id } : {}) },
    });

    return { ...(goal ? { goal } : {}) };
  }
}

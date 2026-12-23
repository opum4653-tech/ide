/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/loop/shared/steps/is-task-complete-core.ts`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import type { BrainOpsStore } from "@app/storage";
import { getWorkingMemorySnapshot, isVerificationStale } from "../../../../../src/app/code/electronMain/host/context/sessionTracker";
import type { BrainScorer, BrainScorerInput, BrainScorerResult } from "./scorerTypes";

export interface TaskCompletionSummary {
  evaluated: boolean;
  complete: boolean;
  results: BrainScorerResult[];
  feedback?: string;
}

export function createWorkspaceVerificationScorer(): BrainScorer {
  return {
    id: "workspace-verification-gate",
    description: "Ensures recent tool failures were resolved by a subsequent verification pass",
    evaluate(input: BrainScorerInput): BrainScorerResult {
      const mem = getWorkingMemorySnapshot(input.cwd);
      const lastFailure = mem.recentFailures[mem.recentFailures.length - 1];
      const lastVerify = mem.verifications[mem.verifications.length - 1];

      if (lastFailure && (!lastVerify || !lastVerify.ok || lastVerify.at < lastFailure.at)) {
        return {
          scorerId: "workspace-verification-gate",
          score: 0,
          passed: false,
          reason: `Unresolved failure in ${lastFailure.tool}: ${lastFailure.summary}. Run verification after fixing before finishing.`,
        };
      }
      if (lastVerify && !lastVerify.ok) {
        return {
          scorerId: "workspace-verification-gate",
          score: 0,
          passed: false,
          reason: `Latest verification (${lastVerify.tool}) failed${lastVerify.summary ? `: ${lastVerify.summary}` : ""}.`,
        };
      }
      if (isVerificationStale(mem, lastVerify)) {
        return {
          scorerId: "workspace-verification-gate",
          score: 0,
          passed: false,
          reason: `Latest verification (${lastVerify!.tool}) is stale because workspace files were edited afterward.`,
        };
      }
      return {
        scorerId: "workspace-verification-gate",
        score: 1,
        passed: true,
        reason: "No unresolved workspace failures detected.",
      };
    },
  };
}

export class TaskCompletionEvaluator {
  private readonly scorers: BrainScorer[] = [];

  constructor(
    private readonly opsStore?: BrainOpsStore,
    initialScorers: readonly BrainScorer[] = [],
  ) {
    for (const s of initialScorers) this.registerScorer(s);
  }

  registerScorer(scorer: BrainScorer): () => void {
    const idx = this.scorers.findIndex((s) => s.id === scorer.id);
    if (idx >= 0) this.scorers[idx] = scorer;
    else this.scorers.push(scorer);
    return () => {
      const pos = this.scorers.indexOf(scorer);
      if (pos >= 0) this.scorers.splice(pos, 1);
    };
  }

  async evaluate(input: BrainScorerInput): Promise<TaskCompletionSummary> {
    if (this.scorers.length === 0) {
      return { evaluated: false, complete: true, results: [] };
    }

    const results: BrainScorerResult[] = [];
    for (const scorer of this.scorers) {
      try {
        const res = await scorer.evaluate(input);
        results.push(res);
        if (this.opsStore) {
          await this.opsStore
            .recordScore({
              scorerId: res.scorerId,
              runId: input.runId,
              sessionId: input.sessionId,
              threadId: input.threadId,
              score: res.score,
              passed: res.passed,
              reason: res.reason,
              metadata: res.metadata,
            })
            .catch(() => undefined);
        }
      } catch (err) {
        // Best-effort scorer policy under redelivery (Mastra is-task-complete-core.ts)
        results.push({
          scorerId: scorer.id,
          score: 1,
          passed: true,
          reason: `Scorer error skipped: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }

    const failed = results.filter((r) => !r.passed);
    if (failed.length === 0) {
      return { evaluated: true, complete: true, results };
    }

    const feedback = failed
      .map((f) => `- [${f.scorerId}] ${f.reason || "Completion check failed."}`)
      .join("\n");
    return {
      evaluated: true,
      complete: false,
      results,
      feedback: `Completion check failed. Address these issues before concluding:\n${feedback}`,
    };
  }
}

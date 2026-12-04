/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { EvalCategory } from "./tasks";

export interface EvalCaseOutcome {
  id: string;
  category: EvalCategory;
  passed: boolean;
  durationMs: number;
  detail: string;
}

export interface EvalScoreReport {
  total: number;
  passed: number;
  failed: number;
  score: number;
  totalDurationMs: number;
  outcomes: EvalCaseOutcome[];
}

export function scoreEvalOutcomes(outcomes: readonly EvalCaseOutcome[]): EvalScoreReport {
  const total = outcomes.length;
  const passed = outcomes.filter((o) => o.passed).length;
  const failed = total - passed;
  const score = total === 0 ? 0 : Math.round((passed / total) * 100);
  const totalDurationMs = outcomes.reduce((acc, o) => acc + o.durationMs, 0);
  return { total, passed, failed, score, totalDurationMs, outcomes: [...outcomes] };
}

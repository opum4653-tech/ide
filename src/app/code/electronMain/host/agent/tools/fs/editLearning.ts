/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Per-model edit tool preference learning adapted from VS Code Copilot Chat
 * (`editToolLearningService.ts` / `editToolLearningStates.ts`).
 */

export type EditToolKind = "edit" | "multiEdit" | "apply_patch";

interface ModelEditStats {
  attempts: Record<EditToolKind, number>;
  failures: Record<EditToolKind, number>;
  consecutiveFailures: Record<EditToolKind, number>;
}

const modelStats = new Map<string, ModelEditStats>();

function ensureBucket(modelKey: string): ModelEditStats {
  const key = (modelKey || "default").toLowerCase();
  let entry = modelStats.get(key);
  if (!entry) {
    entry = {
      attempts: { edit: 0, multiEdit: 0, apply_patch: 0 },
      failures: { edit: 0, multiEdit: 0, apply_patch: 0 },
      consecutiveFailures: { edit: 0, multiEdit: 0, apply_patch: 0 },
    };
    modelStats.set(key, entry);
  }
  return entry;
}

export function recordModelEditOutcome(modelKey: string, tool: EditToolKind, success: boolean): void {
  const bucket = ensureBucket(modelKey);
  bucket.attempts[tool] += 1;
  if (success) {
    bucket.consecutiveFailures[tool] = 0;
  } else {
    bucket.failures[tool] += 1;
    bucket.consecutiveFailures[tool] += 1;
  }
}

export function getLearnedPreferredEditTool(modelKey: string): EditToolKind | undefined {
  const key = (modelKey || "default").toLowerCase();
  const bucket = modelStats.get(key);
  if (!bucket) return undefined;

  if (bucket.consecutiveFailures.apply_patch >= 2) {
    return "multiEdit";
  }
  if (bucket.consecutiveFailures.edit >= 2) {
    return "multiEdit";
  }

  let best: EditToolKind | undefined;
  let bestRate = -1;
  for (const kind of ["multiEdit", "edit", "apply_patch"] as const) {
    const attempts = bucket.attempts[kind];
    if (attempts < 3) continue;
    const rate = (attempts - bucket.failures[kind]) / attempts;
    if (rate > bestRate) {
      bestRate = rate;
      best = kind;
    }
  }
  return best;
}

export function resetModelEditLearning(): void {
  modelStats.clear();
}

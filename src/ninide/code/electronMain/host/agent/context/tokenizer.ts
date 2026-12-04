/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { countTokens } from "@ninide/base";

export { countTokens };

export interface PriorityPromptSection {
  id: string;
  priority: number;
  content: string;
  required?: boolean;
}

export interface PackedPromptResult {
  included: Array<PriorityPromptSection & { tokens: number }>;
  dropped: string[];
  totalTokens: number;
  budget: number;
}

/**
 * Packs prompt sections strictly by descending priority up to `budget` tokens.
 * Required sections are always retained even if they consume the available budget.
 */
export function packPrioritySections(
  sections: readonly PriorityPromptSection[],
  budget: number,
): PackedPromptResult {
  const safeBudget = Math.max(1, budget | 0);
  const sorted = [...sections]
    .filter((s) => s.content.trim().length > 0)
    .sort((a, b) => {
      if (Boolean(a.required) !== Boolean(b.required)) return a.required ? -1 : 1;
      return b.priority - a.priority;
    });

  const included: Array<PriorityPromptSection & { tokens: number }> = [];
  const dropped: string[] = [];
  let totalTokens = 0;

  for (const sec of sorted) {
    const tokens = countTokens(sec.content) + 4;
    if (sec.required || totalTokens + tokens <= safeBudget) {
      included.push({ ...sec, tokens });
      totalTokens += tokens;
    } else {
      dropped.push(sec.id);
    }
  }

  return { included, dropped, totalTokens, budget: safeBudget };
}

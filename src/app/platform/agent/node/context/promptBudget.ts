/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Priority-Ranked Prompt Budgeter adapted from VS Code Copilot Chat (`@vscode/prompt-tsx`):
 * fits mandatory sections first, then admits optional sections strictly in descending
 * priority order while preserving their original relative ordering for KV-cache stability.
 */

import { countTextTokens } from "./tokenCount";

export interface PrioritizedPromptSection {
  id: string;
  content: string;
  priority: number;
  required?: boolean;
  /** Optional shrink hook when raw section exceeds remaining headroom. */
  trimToTokens?: (text: string, maxTokens: number) => string;
}

export interface BudgetedPromptResult {
  sections: string[];
  keptIds: string[];
  droppedIds: string[];
  totalTokens: number;
}

function estimateFallbackTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function measureSectionTokens(text: string): number {
  if (!text) return 0;
  try {
    return countTextTokens(text);
  } catch {
    return estimateFallbackTokens(text);
  }
}

export function budgetPromptSections(
  sections: readonly PrioritizedPromptSection[],
  maxTokens: number,
): BudgetedPromptResult {
  const nonEmpty = sections
    .map((sec, index) => ({ ...sec, index, content: sec.content.trim() }))
    .filter((sec) => sec.content.length > 0);

  if (nonEmpty.length === 0) {
    return { sections: [], keptIds: [], droppedIds: [], totalTokens: 0 };
  }

  const budget = Math.max(128, Math.floor(maxTokens));
  const selectedIndices = new Set<number>();
  const resolvedContent = new Map<number, string>();
  let usedTokens = 0;

  // 1. Always keep required sections first (preserving KV prefix foundation).
  for (const sec of nonEmpty) {
    if (!sec.required) continue;
    selectedIndices.add(sec.index);
    resolvedContent.set(sec.index, sec.content);
    usedTokens += measureSectionTokens(sec.content);
  }

  // 2. Admit optional sections in descending priority order (ties keep earlier index).
  const optional = nonEmpty
    .filter((sec) => !sec.required)
    .sort((a, b) => (b.priority !== a.priority ? b.priority - a.priority : a.index - b.index));

  for (const sec of optional) {
    const remaining = budget - usedTokens;
    if (remaining <= 0) continue;

    const cost = measureSectionTokens(sec.content);
    if (cost <= remaining) {
      selectedIndices.add(sec.index);
      resolvedContent.set(sec.index, sec.content);
      usedTokens += cost;
      continue;
    }

    if (sec.trimToTokens && remaining >= 64) {
      const trimmed = sec.trimToTokens(sec.content, remaining).trim();
      if (trimmed) {
        const trimmedCost = measureSectionTokens(trimmed);
        if (trimmedCost <= remaining) {
          selectedIndices.add(sec.index);
          resolvedContent.set(sec.index, trimmed);
          usedTokens += trimmedCost;
          continue;
        }
      }
    }
  }

  // 3. Emit in original positional order so prefix tokens never reshuffle.
  const ordered = nonEmpty
    .slice()
    .sort((a, b) => a.index - b.index);

  const outSections: string[] = [];
  const keptIds: string[] = [];
  const droppedIds: string[] = [];

  for (const sec of ordered) {
    if (selectedIndices.has(sec.index)) {
      outSections.push(resolvedContent.get(sec.index) ?? sec.content);
      keptIds.push(sec.id);
    } else {
      droppedIds.push(sec.id);
    }
  }

  return {
    sections: outSections,
    keptIds,
    droppedIds,
    totalTokens: usedTokens,
  };
}

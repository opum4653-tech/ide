/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AutoModeStrategy } from "../../../../../src/app/code/electronMain/host/piResources/config";

export type TaskComplexityTier = "simple" | "standard" | "complex";

export type BrainReasoningEffort = "minimal" | "low" | "medium" | "high";

export interface TaskComplexityAssessment {
  tier: TaskComplexityTier;
  score: number;
  strategy: AutoModeStrategy;
  effort: BrainReasoningEffort;
  signals: string[];
}

const FILE_PATH_RE = /(?:^|[\s"'`(])(?:[\w.-]+\/)+[\w.-]+\.[a-z0-9]{1,8}\b/gi;
const MULTI_STEP_RE =
  /\b(refactor\w*|migrat\w+|redesign\w*|architect\w*|end[- ]to[- ]end|across|integr\w+|benchmark\w*|all (?:files|tests|callsites)|everywhere)\b/i;
const ERROR_RE = /(stack trace|traceback|\w*Error:|exception|crash\w*|failed to|exit code [1-9])/i;
const DEEP_WORK_RE =
  /\b(architect\w*|refactor\w*|debug\w*|deadlock|race condition|migrat\w+|security|audit\w*|optimi[sz]\w+|compiler|kernel|root cause|multi[- ]file)\b/gi;
const LIST_LINE_RE = /^\s*(?:[-*]|\d+[.)])\s+\S/gm;
const CODE_FENCE_RE = /```/g;
const CASUAL_RE = /^(?:hi|hello|hey|thanks|thank you|ok|okay|হ্যালো|হাই|ধন্যবাদ|ঠিক আছে)\b/i;
const SIMPLE_QUESTION_RE = /^(?:what|who|which|where|when|why|how)\b[^?.]{0,80}\?*$/i;

function countMatches(text: string, re: RegExp): number {
  const matches = text.match(re);
  return matches ? matches.length : 0;
}

export function strategyForTier(tier: TaskComplexityTier): AutoModeStrategy {
  switch (tier) {
    case "simple":
      return "speed";
    case "complex":
      return "quality";
    default:
      return "balanced";
  }
}

export function effortForTier(tier: TaskComplexityTier): BrainReasoningEffort {
  switch (tier) {
    case "simple":
      return "minimal";
    case "complex":
      return "medium";
    default:
      return "low";
  }
}

/**
 * Scores a user request so the brain can pick a light model for small asks
 * and a reasoning model for broad, multi-file or error-driven work.
 */
export function assessTaskComplexity(text: string | undefined): TaskComplexityAssessment {
  const raw = typeof text === "string" ? text : "";
  const trimmed = raw.trim();
  const signals: string[] = [];
  let score = 0;

  const chars = trimmed.length;
  if (chars > 250) {
    score += 1;
    signals.push("long-prompt");
  }
  if (chars > 800) {
    score += 1;
    signals.push("very-long-prompt");
  }
  if (chars > 2000) {
    score += 1;
    signals.push("huge-prompt");
  }

  const filePaths = countMatches(trimmed, FILE_PATH_RE);
  if (filePaths >= 2) {
    score += filePaths >= 5 ? 2 : 1;
    signals.push(`files:${filePaths}`);
  }

  if (MULTI_STEP_RE.test(trimmed)) {
    score += 1;
    signals.push("multi-step");
  }

  const deepHits = new Set(
    (trimmed.match(DEEP_WORK_RE) ?? []).map((hit) => hit.toLowerCase().replace(/\s+/g, " ")),
  );
  if (deepHits.size >= 3) {
    score += 2;
    signals.push("deep-work");
  } else if (deepHits.size >= 1) {
    score += 1;
    signals.push("focused-work");
  }

  if (ERROR_RE.test(trimmed)) {
    score += 1;
    signals.push("error-driven");
  }

  const listLines = countMatches(trimmed, LIST_LINE_RE);
  if (listLines >= 4) {
    score += 1;
    signals.push(`checklist:${listLines}`);
  }

  const fences = countMatches(trimmed, CODE_FENCE_RE);
  if (fences >= 2) {
    score += 1;
    signals.push("code-blocks");
  }

  const casual = chars > 0 && (CASUAL_RE.test(trimmed) || (chars <= 60 && SIMPLE_QUESTION_RE.test(trimmed)));
  if (casual) {
    score = 0;
    signals.length = 0;
    signals.push("casual");
  } else if (chars > 0 && chars <= 120 && !MULTI_STEP_RE.test(trimmed) && filePaths === 0) {
    score = Math.min(score, 1);
    signals.push("short-ask");
  }

  const tier: TaskComplexityTier = score <= 1 ? "simple" : score <= 3 ? "standard" : "complex";
  return {
    tier,
    score,
    strategy: strategyForTier(tier),
    effort: effortForTier(tier),
    signals,
  };
}

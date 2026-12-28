/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Wildcard permission & non-escalation rule evaluation adapted from OpenCode (`permission/evaluate.ts` & `arity.ts`, MIT License).
 *--------------------------------------------------------------------------------------------*/

import { minimatch } from "minimatch";
import type { PermissionAction, PermissionRule } from "@app/authPermission";

export interface PermissionEvaluation {
  action: PermissionAction;
  matchedRule?: PermissionRule;
  reason: string;
}

/**
 * Extracts a normalized command prefix for bash/powershell arity matching (OpenCode `arity.ts`),
 * collapsing extra whitespace so wildcard rules match deterministically.
 */
export function normalizeCommandPattern(command: string): string {
  return command.trim().replace(/\s+/g, " ");
}

function globMatch(pattern: string, candidate: string): boolean {
  return minimatch(candidate, pattern, {
    nocase: process.platform === "win32",
    dot: true,
    noglobstar: false,
  });
}

function ruleSpecificityScore(rule: PermissionRule): number {
  const toolScore = rule.tool.includes("*") ? 0 : 100;
  const pattern = rule.pattern ?? "*";
  const literalChars = pattern.replace(/[*?[\]]/g, "").length;
  const patternScore = pattern === "*" ? 0 : 50 + literalChars;
  return toolScore + patternScore;
}

/**
 * Evaluates explicit wildcard permission rules (`allow` / `ask` / `deny`) with specificity-first
 * precedence (`deny` wins ties at equal specificity; subagent-restricted ruleset intersects cleanly).
 */
export function evaluateWildcardPermission(
  rules: readonly PermissionRule[],
  toolName: string,
  targetPattern?: string,
): PermissionEvaluation | undefined {
  const normalizedTool = toolName.trim().toLowerCase();
  const normalizedTarget = targetPattern ? normalizeCommandPattern(targetPattern) : "";

  const matches: Array<{ rule: PermissionRule; score: number; index: number }> = [];
  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i]!;
    if (!globMatch(rule.tool.trim().toLowerCase(), normalizedTool)) continue;
    if (rule.pattern && !globMatch(rule.pattern, normalizedTarget)) continue;
    matches.push({ rule, score: ruleSpecificityScore(rule), index: i });
  }

  if (matches.length === 0) return undefined;

  matches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const rank = (act: PermissionAction): number => (act === "deny" ? 3 : act === "ask" ? 2 : 1);
    const rankDiff = rank(b.rule.action) - rank(a.rule.action);
    if (rankDiff !== 0) return rankDiff;
    return b.index - a.index;
  });

  const winner = matches[0]!.rule;
  return {
    action: winner.action,
    matchedRule: winner,
    reason: `Matched permission rule ${winner.action}:${winner.tool}${winner.pattern ? `(${winner.pattern})` : ""}`,
  };
}

/**
 * Non-escalation intersection for delegated subagents (OpenCode subagent rule inheritance):
 * any child rule attempting to permit what parent denies or asks is clamped down to parent restriction.
 */
export function intersectPermissionRules(
  parentRules: readonly PermissionRule[],
  childRules: readonly PermissionRule[],
): PermissionRule[] {
  const parentDeny = parentRules.filter((r) => r.action === "deny");
  const parentAsk = parentRules.filter((r) => r.action === "ask");
  const clampedChild = childRules.map((rule): PermissionRule => {
    if (rule.action === "deny") return rule;
    const parentEval = evaluateWildcardPermission(parentRules, rule.tool, rule.pattern);
    if (parentEval?.action === "deny") {
      return { ...rule, action: "deny" };
    }
    if (parentEval?.action === "ask" && rule.action === "allow") {
      return { ...rule, action: "ask" };
    }
    return rule;
  });
  return [...clampedChild, ...parentAsk, ...parentDeny];
}

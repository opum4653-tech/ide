/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { assessTaskComplexity } from "../../../../../../packages/agents/brain/src/routing/complexityRouter";

export interface ModelRouteCandidate {
  providerId: string;
  modelId: string;
  input?: readonly string[];
  contextWindow?: number;
  reasoning?: boolean;
  cost?: { input?: number };
}

export interface ModelRouteRequest {
  prompt: string;
  candidates?: ModelRouteCandidate[];
  sessionProviderId?: string;
  contextTokens?: number;
  requiresImages?: boolean;
}

export interface ModelRouteResult {
  providerId: string;
  modelId: string;
  reason: "complex-reasoning-tier" | "fast-efficient-tier";
}

/**
 * Complexity & capability-based TS auto-router fallback (mirrors Copilot's `automodeService.ts`):
 * picks flagship reasoning models for complex/deep prompts and fast/low-cost models for simple queries.
 * The prompt score comes from the Brain's shared complexity router so every caller uses one scorer.
 */
export function routeAutoModelLocal(request: ModelRouteRequest): ModelRouteResult {
  const candidates = request.candidates ?? [];
  if (candidates.length === 0) {
    throw new Error("Auto model routing failed: no candidate models configured");
  }

  const contextTokens = request.contextTokens ?? 0;
  const eligible = candidates.filter((c) => {
    if (request.requiresImages && Array.isArray(c.input) && !c.input.includes("image")) {
      return false;
    }
    if (contextTokens > 0 && typeof c.contextWindow === "number" && c.contextWindow < contextTokens) {
      return false;
    }
    return true;
  });
  const pool = eligible.length > 0 ? eligible : candidates;

  const assessment = assessTaskComplexity(request.prompt);
  const isComplex =
    assessment.tier !== "simple" ||
    contextTokens > 40_000 ||
    request.prompt.length > 420;

  const scored = pool.map((c) => {
    let score = 0;
    if (request.sessionProviderId && c.providerId === request.sessionProviderId) score += 20;
    const inputCost = c.cost?.input ?? 1;
    if (isComplex) {
      if (c.reasoning) score += 50;
      score += Math.min(30, (c.contextWindow ?? 0) / 10_000);
    } else {
      if (!c.reasoning) score += 15;
      score += Math.max(0, 35 - inputCost * 5);
    }
    return { candidate: c, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const winner = scored[0]!.candidate;
  return {
    providerId: winner.providerId,
    modelId: winner.modelId,
    reason: isComplex ? "complex-reasoning-tier" : "fast-efficient-tier",
  };
}

export async function routeAutoModel(request: ModelRouteRequest): Promise<ModelRouteResult> {
  return routeAutoModelLocal(request);
}

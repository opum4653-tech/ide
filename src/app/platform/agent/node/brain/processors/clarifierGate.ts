/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { BrainProcessor, ProcessInputArgs } from "./processorTypes";

const FILE_PATH_COUNT_RE = /(?:^|[\s"'`(])(?:[\w.-]+\/)+[\w.-]+\.[a-z0-9]{1,8}\b/gi;
const CONTRACT_IMPACT_ANCHOR_RE =
  /\b(?:IPC|RPC|SQLite|schema|migration|protocol|api\s+contract|breaking\s+change)\b/i;

export interface PromptClarityAssessment {
  needsClarification: boolean;
  needsImpactAnalysis: boolean;
  reasons: string[];
}

/**
 * Language-agnostic structural impact detector (`Agent Harness != LLM Model`).
 * Human-language ambiguity resolution is handled natively by the model + `askQuestions`;
 * this gate inspects only structural multi-file/contract indicators (multiple path anchors,
 * structured multi-step specs, or explicit IPC/schema/migration keywords).
 */
export function assessPromptClarityAndImpact(prompt: string): PromptClarityAssessment {
  const trimmed = prompt.trim();
  if (!trimmed || trimmed.startsWith("/")) {
    return { needsClarification: false, needsImpactAnalysis: false, reasons: [] };
  }

  const reasons: string[] = [];
  const filePathMatches = trimmed.match(FILE_PATH_COUNT_RE) ?? [];
  const hasLineStructure = trimmed.includes("\n") && /\d+\.\s+\S/.test(trimmed);
  const needsImpactAnalysis =
    filePathMatches.length >= 3 ||
    CONTRACT_IMPACT_ANCHOR_RE.test(trimmed) ||
    (hasLineStructure && trimmed.length >= 220);

  if (needsImpactAnalysis) {
    reasons.push("multi_file_or_contract_change");
  }

  return { needsClarification: false, needsImpactAnalysis, reasons };
}

export function createClarifierAndImpactGateProcessor(): BrainProcessor {
  return {
    id: "clarifier-and-impact-gate",
    name: "Pre-Edit Structural Impact Analysis Gate",
    async processInput(args: ProcessInputArgs) {
      if (!args.signalLane) return undefined;
      const assessment = assessPromptClarityAndImpact(args.prompt);
      if (!assessment.needsImpactAnalysis) {
        return undefined;
      }

      await args.signalLane.sendSignal({
        threadId: args.threadId,
        category: "reactive",
        transient: true,
        tagName: "impactAnalysisRequired",
        cacheKey: `impact:${args.runId}`,
        contents:
          "Multi-file or contract change: map callers/dependents first (`impactAnalysis`, `astRefs`, `workspace_repomap`), then execute cleanly.",
      });

      return undefined;
    },
  };
}

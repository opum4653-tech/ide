/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { BrainProcessor, ProcessInputArgs } from "./processorTypes";

const READONLY_QUERY_RE =
  /^\s*(what\s+is|what\s+are|where\s+is|how\s+does|how\s+do|explain|describe|show\s+me|list|status|summarize|tell\s+me|check\s+status|why\s+did|why\s+does|koto|ki\s+holo|deken|bujhao)\b/i;

const WRITE_OR_BUILD_INTENT_RE =
  /\b(build|create|make|add|implement|refactor|redesign|rewrite|migrate|upgrade|fix|change|modify|update|integrate|convert|split|extract|setup|configure|design|banao|koro|koren|add\s*koren|fix\s*koren|banan)\b/i;

const CONCRETE_ANCHOR_RE =
  /([a-z0-9_-]+\.(ts|tsx|js|jsx|mjs|cjs|py|php|go|rs|java|css|scss|html|json|md|yml|yaml|sql)\b|`[^`]+`|[a-z0-9_]+\/[a-z0-9_]+|:\d+|\bline\s+\d+\b|\b[a-z]+[A-Z][A-Za-z0-9]{2,}\b|\b[A-Z][a-z]+[A-Z][A-Za-z0-9]+\b|\b[a-z]+_[a-z]+\b|\b(?:IPC|RPC|SQLite|GraphQL|OAuth|JWT|MCP|PTY|LSP|AST|DAG|WASM|ONNX|gRPC|SSE|Error|TypeError|ReferenceError|SyntaxError|ENOENT|SQLITE_|TS\d{3,5})\b)/;

const MULTI_FILE_IMPACT_RE =
  /\b(refactor|rename|migrate|architecture|redesign|extract|split|across\s+all|all\s+files|multi[- ]file|breaking|database|schema|migration|endpoint|api\s+contract|ipc|interface|protocol|store|workflow|pipeline)\b/i;

const BROAD_UNDERSPECIFIED_TERMS_RE =
  /\b(something|anything|better|improve|clean\s*up|system|feature|app|dashboard|page|backend|frontend|auth|ui|ux|module|project|feature)\b/i;

export interface PromptClarityAssessment {
  needsClarification: boolean;
  needsImpactAnalysis: boolean;
  reasons: string[];
}

export function assessPromptClarityAndImpact(prompt: string): PromptClarityAssessment {
  const trimmed = prompt.trim();
  if (!trimmed || trimmed.startsWith("/")) {
    return { needsClarification: false, needsImpactAnalysis: false, reasons: [] };
  }

  const reasons: string[] = [];
  const hasConcreteAnchor = CONCRETE_ANCHOR_RE.test(trimmed);
  const hasLineStructure = trimmed.includes("\n") || /\d+\.\s+\S/.test(trimmed);
  const isReadonlyQuestion = READONLY_QUERY_RE.test(trimmed) && !WRITE_OR_BUILD_INTENT_RE.test(trimmed);
  const hasWriteIntent = WRITE_OR_BUILD_INTENT_RE.test(trimmed);

  // Ambiguity trigger: write/design request that lacks concrete targets, file anchors, errors, or structured steps
  const needsClarification =
    !isReadonlyQuestion &&
    hasWriteIntent &&
    !hasConcreteAnchor &&
    !hasLineStructure &&
    trimmed.length <= 160 &&
    (trimmed.split(/\s+/u).length <= 14 || BROAD_UNDERSPECIFIED_TERMS_RE.test(trimmed));

  if (needsClarification) {
    reasons.push("underspecified_target_scope");
  }

  // Impact analysis trigger: multi-file refactors, schema/API/IPC/workflow changes
  const needsImpactAnalysis = !isReadonlyQuestion && (MULTI_FILE_IMPACT_RE.test(trimmed) || (hasWriteIntent && hasLineStructure && trimmed.length >= 220));
  if (needsImpactAnalysis) {
    reasons.push("multi_file_or_contract_change");
  }

  return { needsClarification, needsImpactAnalysis, reasons };
}

export function createClarifierAndImpactGateProcessor(): BrainProcessor {
  return {
    id: "clarifier-and-impact-gate",
    name: "Ambiguity Clarifier & Pre-Edit Impact Analysis Gate",
    async processInput(args: ProcessInputArgs) {
      if (!args.signalLane) return undefined;
      // Do not trigger clarification on follow-up turns in an active conversation
      // (e.g. "bug fix koro" right after a review).
      const assessment = assessPromptClarityAndImpact(args.prompt);
      const isInitialTurn = !args.messages || args.messages.length <= 2;
      const shouldClarify = assessment.needsClarification && isInitialTurn;
      if (!shouldClarify && !assessment.needsImpactAnalysis) {
        return undefined;
      }

      if (shouldClarify) {
        await args.signalLane.sendSignal({
          threadId: args.threadId,
          category: "reactive",
          transient: true,
          tagName: "clarificationAdvised",
          cacheKey: `clarify:${args.runId}`,
          contents: [
            "The request asks to create, change, or fix behavior without concrete target files, symbols, or acceptance criteria.",
            "Before editing files or guessing requirements:",
            "1. Inspect top-level context minimally if needed (`ls`, `workspace_repomap`, or `taskCheck`).",
            "2. If key design/behavior/scope choices remain ambiguous, call `askQuestions` with 2-4 crisp multiple-choice questions and wait for the user's answer before writing code.",
            "3. Only proceed straight to implementation once requirements and target files are unambiguous.",
          ].join("\n"),
        });
      }

      if (assessment.needsImpactAnalysis) {
        await args.signalLane.sendSignal({
          threadId: args.threadId,
          category: "reactive",
          transient: true,
          tagName: "impactAnalysisRequired",
          cacheKey: `impact:${args.runId}`,
          contents: [
            "This task involves architectural refactoring, shared contracts, schemas, or multi-file changes.",
            "Mandatory Pre-Edit Impact Analysis:",
            "1. Map callers, dependents, exported types, IPC/API contracts, and schema references using `impactAnalysis`, `astRefs`, `astCalls`, `astDef`, `workspace_repomap`, or `codebaseSearch` before modifying any file.",
            "2. Break complex changes into a dependency-ordered DAG via `taskWrite` (or `submitPlan` when in plan mode) noting impacted downstream modules and verification checks.",
          ].join("\n"),
        });
      }

      return undefined;
    },
  };
}

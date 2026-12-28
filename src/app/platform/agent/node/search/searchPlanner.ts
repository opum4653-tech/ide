/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ClassifiedQuery } from "./intentClassifier";
import type {
  IndexCoverage,
  SearchHit,
  SearchMatchType,
  SearchMethod,
  SearchPlan,
} from "./types";

const TEST_OR_DOC_PATH_RE = /(?:^|\/)(?:test|tests|__tests__|spec|__mocks__|docs)\/|\.(?:test|spec|e2e)\.[^.]+$|\.md$/i;
const COMMENT_LINE_RE = /^\s*(?:\/\/|\/\*|\*(?:\s|$)|#(?!!))/;

const MATCH_TYPE_WEIGHT: Readonly<Record<SearchMatchType, number>> = {
  definition: 1.65,
  implementation: 1.35,
  exact_match: 1.3,
  reference: 1.2,
  ast_match: 1.15,
  dependency_edge: 1.05,
  file_match: 1.0,
  approximate_reference: 0.9,
  semantic_candidate: 0.72,
  comment_or_test: 0.42,
};

export function planSearchExecution(options: {
  rawQuery: string;
  classified: ClassifiedQuery;
  generatedQueries: readonly string[];
  coverage: IndexCoverage;
  explicitPattern?: string;
  scopeDirs?: readonly string[];
  hasCodebaseStore: boolean;
  hasKnowledgeStore: boolean;
}): SearchPlan {
  const { classified, coverage, explicitPattern, hasCodebaseStore, hasKnowledgeStore } = options;
  const methods = new Set<SearchMethod>();

  switch (classified.intent) {
    case "file_discovery":
      methods.add("path_index");
      if (classified.expandedTerms.length > 0) {
        methods.add(coverage.indexedFiles > 0 ? "trigram_index" : "ripgrep_live");
      }
      if (hasCodebaseStore) methods.add("symbol_index");
      break;

    case "exact_text":
    case "error_investigation":
      methods.add(coverage.indexedFiles > 0 ? "trigram_index" : "ripgrep_live");
      if (classified.fileHints.length > 0) methods.add("path_index");
      if (hasCodebaseStore && classified.exactIdentifiers.length > 0) methods.add("symbol_index");
      break;

    case "function_definition":
      if (hasCodebaseStore) methods.add("symbol_index");
      methods.add(coverage.indexedFiles > 0 ? "trigram_index" : "ripgrep_live");
      methods.add("path_index");
      break;

    case "reference_discovery":
    case "dependency_investigation":
    case "change_impact":
      methods.add(coverage.indexedFiles > 0 ? "trigram_index" : "ripgrep_live");
      if (hasCodebaseStore) {
        methods.add("symbol_index");
        methods.add("dependency_graph");
      }
      methods.add("git_history");
      break;

    case "api_tracing":
    case "config_discovery":
      methods.add("path_index");
      methods.add(coverage.indexedFiles > 0 ? "trigram_index" : "ripgrep_live");
      if (hasCodebaseStore) {
        methods.add("dependency_graph");
        methods.add("hybrid_semantic");
      }
      break;

    case "unknown_identifier":
    case "feature_discovery":
    case "architecture_discovery":
    case "natural_language":
    default:
      methods.add("path_index");
      if (hasCodebaseStore) {
        methods.add("symbol_index");
        methods.add("hybrid_semantic");
        methods.add("dependency_graph");
      }
      if (classified.literalPatterns.length > 0 || classified.expandedTerms.length > 0) {
        methods.add(coverage.indexedFiles > 0 ? "trigram_index" : "ripgrep_live");
      }
      if (hasKnowledgeStore) methods.add("knowledge_graph");
      break;
  }

  return {
    intent: classified.intent,
    originalQuery: options.rawQuery,
    generatedQueries: [...options.generatedQueries],
    literalPatterns: explicitPattern ? [explicitPattern] : [...classified.literalPatterns],
    methodsSelected: [...methods],
    scopeDirs: options.scopeDirs ? [...options.scopeDirs] : [],
    shouldVerifyOnDisk: true,
  };
}

export function classifyMatchSpecificity(
  relPath: string,
  snippet: string,
  baseType: SearchMatchType,
  wantsTests: boolean,
): SearchMatchType {
  if (!wantsTests && (TEST_OR_DOC_PATH_RE.test(relPath) || COMMENT_LINE_RE.test(snippet))) {
    return "comment_or_test";
  }
  return baseType;
}

/**
 * Combines hits across multiple indexes via Reciprocal Rank Fusion (`k = 60`),
 * evidence-hierarchy weighting, and same-(file, near-line) deduplication.
 */
export function fuseAndRankSearchHits(
  rankedLists: ReadonlyArray<{ method: SearchMethod; hits: readonly SearchHit[] }>,
  options: { wantsTests: boolean; maxResults?: number },
): SearchHit[] {
  const maxResults = Math.max(1, Math.min(200, options.maxResults ?? 40));
  const fused = new Map<string, { rrfScore: number; best: SearchHit }>();

  for (const list of rankedLists) {
    for (let rankIdx = 0; rankIdx < list.hits.length; rankIdx += 1) {
      const hit = list.hits[rankIdx]!;
      const adjustedType = classifyMatchSpecificity(
        hit.file,
        hit.snippet,
        hit.matchType,
        options.wantsTests,
      );
      const weight = MATCH_TYPE_WEIGHT[adjustedType] ?? 1.0;
      const contrib = (1 / (60 + rankIdx + 1)) * weight;

      // Collapse hits on same file within 3 lines while merging rank scores
      const bucketLine = Math.floor(Math.max(0, hit.line - 1) / 3);
      const dedupKey = `${hit.file}:${bucketLine}`;
      const existing = fused.get(dedupKey);
      const normalizedHit: SearchHit = { ...hit, matchType: adjustedType };

      if (!existing) {
        fused.set(dedupKey, { rrfScore: contrib, best: normalizedHit });
      } else {
        const nextScore = existing.rrfScore + contrib;
        const keepNew =
          MATCH_TYPE_WEIGHT[normalizedHit.matchType] > MATCH_TYPE_WEIGHT[existing.best.matchType] ||
          (normalizedHit.matchType === existing.best.matchType && normalizedHit.confidence > existing.best.confidence);
        fused.set(dedupKey, {
          rrfScore: nextScore,
          best: keepNew ? normalizedHit : existing.best,
        });
      }
    }
  }

  return [...fused.values()]
    .map(({ rrfScore, best }) => ({
      ...best,
      score: Number((rrfScore + best.confidence * 0.01).toFixed(6)),
    }))
    .sort((a, b) => b.score - a.score || a.file.localeCompare(b.file) || a.line - b.line)
    .slice(0, maxResults);
}

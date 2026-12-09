/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { DiscoveryRunStatus, DualCoverageSummary } from "@app/storage";

export type SearchIntent =
  | "exact_text"
  | "unknown_identifier"
  | "file_discovery"
  | "function_definition"
  | "reference_discovery"
  | "feature_discovery"
  | "error_investigation"
  | "api_tracing"
  | "dependency_investigation"
  | "architecture_discovery"
  | "config_discovery"
  | "change_impact"
  | "natural_language";

export type SearchMethod =
  | "path_index"
  | "trigram_index"
  | "ripgrep_live"
  | "symbol_index"
  | "ts_ast"
  | "lsp"
  | "hybrid_semantic"
  | "knowledge_graph"
  | "dependency_graph"
  | "git_history";

export type SearchMatchType =
  | "definition"
  | "implementation"
  | "reference"
  | "approximate_reference"
  | "exact_match"
  | "file_match"
  | "ast_match"
  | "semantic_candidate"
  | "dependency_edge"
  | "comment_or_test";

export type IndexCoverageStatus =
  | "fully_indexed"
  | "partially_indexed"
  | "live_scanned"
  | "mixed_overlay"
  | "potentially_stale";

export interface IndexCoverage {
  status: IndexCoverageStatus;
  totalKnownFiles: number;
  indexedFiles: number;
  dirtyOverlayFiles: number;
  indexingInProgress: boolean;
  usedLiveFallback: boolean;
  headRevision?: string;
  discoveryStatus?: DiscoveryRunStatus;
  searchCoverage?: DualCoverageSummary["searchCoverage"];
  semanticIndexCoverage?: DualCoverageSummary["semanticIndexCoverage"];
}

export interface SemanticRetrievalCoverage {
  mode?: "exact_small" | "bounded_partial" | "empty";
  approximate: boolean;
  semanticPartial: boolean;
  examinedCandidates: number;
  eligibleCandidateEstimate: number;
  examinedRatio: number;
  continuationCursor: string | null;
  retrievalBudgetExhausted: boolean;
  incompatibleSkippedCount?: number;
}

export interface SearchHit {
  file: string;
  line: number;
  endLine: number;
  snippet: string;
  method: SearchMethod;
  matchType: SearchMatchType;
  symbol?: string;
  symbolKind?: string;
  freshness: "verified_disk" | "indexed" | "stale_skipped";
  confidence: number;
  score: number;
  approximate?: boolean;
}

export interface SearchPlan {
  intent: SearchIntent;
  originalQuery: string;
  generatedQueries: string[];
  literalPatterns: string[];
  methodsSelected: SearchMethod[];
  scopeDirs: string[];
  shouldVerifyOnDisk: boolean;
}

export interface SearchExecutionResult {
  query: string;
  intent: SearchIntent;
  plan: SearchPlan;
  coverage: IndexCoverage;
  semanticRetrievalCoverage?: SemanticRetrievalCoverage;
  hits: SearchHit[];
  files: string[];
  symbols: Array<{ name: string; kind: string; file: string; line: number; endLine: number; signature: string }>;
  dependencies: Array<{ fromFile: string; fromSymbol: string; edgeKind: string; toTarget: string; line: number }>;
  elapsedMs: number;
  stoppedReason: "sufficient_evidence" | "adaptive_expanded_complete" | "budget_reached" | "no_matches";
}

export interface PathIndexEntry {
  id: number;
  relPath: string;
  lowerRel: string;
  baseName: string;
  lowerBase: string;
  dirPath: string;
  ext: string;
  sizeBytes: number;
  mtimeMs: number;
  isTest: boolean;
  isConfig: boolean;
  generation: number;
}

export interface GrepMatchLine {
  file: string;
  line: number;
  text: string;
  isContext?: boolean;
}

export interface TrigramSearchOptions {
  pattern: string;
  literal?: boolean;
  ignoreCase?: boolean;
  glob?: string;
  subPath?: string;
  maxMatches?: number;
  contextLines?: number;
  signal?: AbortSignal;
}

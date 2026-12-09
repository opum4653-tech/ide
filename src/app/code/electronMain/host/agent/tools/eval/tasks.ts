/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type EvalCategory = "context" | "guard" | "router" | "lsp" | "workflow" | "security" | "multiagent" | "recovery";

export interface EvalTaskSpec {
  id: string;
  category: EvalCategory;
  title: string;
  description: string;
}

export const DEFAULT_EVAL_TASKS: readonly EvalTaskSpec[] = [
  { id: "context.scopedRules", category: "context", title: "Scoped agent rules discovery", description: "Loads nested AGENTS.md and .app/rules globs deterministically." },
  { id: "context.rulePriority", category: "context", title: "Nested directory rule ordering", description: "Discovers deeper ancestor rules cleanly alongside workspace root policies." },
  { id: "context.tsAstChunking", category: "context", title: "TypeScript AST symbols & edges", description: "Extracts TS AST symbols, imports, calls, and semantic chunks via WASM." },
  { id: "context.pyAstRouteEdge", category: "context", title: "Python FastAPI route edge extraction", description: "Parses Python AST symbols and HTTP route endpoints." },
  { id: "context.phpAstDbEdge", category: "context", title: "PHP Laravel DB edge extraction", description: "Parses PHP AST symbols, HTTP routes, and SQL/DB table references." },
  { id: "context.goAstImport", category: "context", title: "Go AST symbols & imports", description: "Parses Go function declarations and package imports." },
  { id: "context.rustAstStruct", category: "context", title: "Rust AST structs & functions", description: "Parses Rust struct items, functions, and use imports." },
  { id: "context.semanticEmbedL2", category: "context", title: "384-dim dense embedding normalization", description: "Produces L2-normalized 384-dim vectors deterministically." },
  { id: "context.codebaseHybridSearch", category: "context", title: "Hybrid BM25 + vector code search", description: "Ranks relevant symbols above distractors via SQLite FTS5 + cosine RRF." },
  { id: "context.impactAnalysisDb", category: "context", title: "Cross-layer impact edge tracing", description: "Traces callers, API routes, and DB tables prior to refactoring." },
  { id: "guard.secretScrubber", category: "security", title: "Tool output secret scrubbing", description: "Redacts API keys, GitHub tokens, and private keys before leaving host." },
  { id: "guard.loopBreaker", category: "guard", title: "Repeated failing tool loop termination", description: "Blocks infinite identical tool call loops after threshold." },
  { id: "guard.win32AbsEscape", category: "security", title: "Windows cross-drive escape rejection", description: "Blocks absolute paths pointing outside workspace root." },
  { id: "guard.adsStreamBlocked", category: "security", title: "NTFS Alternate Data Stream guard", description: "Rejects colon-suffixed Alternate Data Stream file escapes." },
  { id: "guard.parentTraversal", category: "security", title: "Parent directory traversal blocking", description: "Rejects relative '../' paths escaping workspace confinement." },
  { id: "guard.distillerAnsiStrip", category: "guard", title: "ANSI escape sequence stripping", description: "Strips ANSI terminal codes cleanly before context injection." },
  { id: "guard.distillerPromptStall", category: "recovery", title: "Interactive prompt stall detection", description: "Detects interactive stdin confirmation hangs immediately." },
  { id: "guard.distillerOutputCompress", category: "context", title: "Terminal error-preserving compression", description: "Caps verbose terminal logs while retaining head & error tails." },
  { id: "guard.resourceLockKeys", category: "multiagent", title: "Disjoint resource lock key extraction", description: "Derives path-scoped locks for mutations and server locks for MCP." },
  { id: "router.toolSearch", category: "router", title: "Dynamic tool catalog readonly enforcement", description: "Enforces readonly tool filters in Ask mode." },
  { id: "router.planModeReadonly", category: "router", title: "Plan mode safe inspection boundary", description: "Includes impactAnalysis/AST tools in plan mode without write tools." },
  { id: "router.architectEditorRouting", category: "router", title: "Architect/Editor role prompt routing", description: "Builds distinct architect-editor split configuration cleanly." },
  { id: "lsp.tsMarkers", category: "lsp", title: "TypeScript AST & compiler diagnostics", description: "Detects real TypeScript type errors and workspace symbols." },
  { id: "lsp.multiRootPython", category: "lsp", title: "Python subproject root discovery", description: "Walks up directory tree to locate pyproject.toml." },
  { id: "lsp.multiRootPhp", category: "lsp", title: "PHP subproject root discovery", description: "Walks up directory tree to locate composer.json." },
  { id: "lsp.multiRootGo", category: "lsp", title: "Go module root discovery", description: "Walks up directory tree to locate go.mod." },
  { id: "lsp.multiRootRust", category: "lsp", title: "Rust crate root discovery", description: "Walks up directory tree to locate Cargo.toml." },
  { id: "workflow.taskGraphCycle", category: "workflow", title: "Task DAG cycle prevention", description: "Rejects circular dependency edges in persistent TaskGraphStore." },
  { id: "workflow.stuckMonologue", category: "recovery", title: "Stuck monologue loop detection", description: "Detects repeated identical assistant monologues without progress." },
  { id: "workflow.stuckOverflowThrash", category: "recovery", title: "Context overflow thrashing guard", description: "Detects repeated context window overflow errors in sequence." },
  { id: "workflow.criticReadOnlySkip", category: "workflow", title: "Critic read-only bypass efficiency", description: "Skips post-turn critic check cleanly on read-only Q&A turns." },
  { id: "workflow.failoverClassify429", category: "recovery", title: "HTTP 429 rate-limit failover classification", description: "Classifies transient 429 provider errors for circuit-breaker failover." },
];

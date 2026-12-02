/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type EvalCategory = "context" | "guard" | "router" | "lsp" | "workflow";

export interface EvalTaskSpec {
  id: string;
  category: EvalCategory;
  title: string;
  description: string;
}

export const DEFAULT_EVAL_TASKS: readonly EvalTaskSpec[] = [
  {
    id: "context.scopedRules",
    category: "context",
    title: "Scoped agent rules discovery",
    description: "Loads AGENTS.md / .niniderules / CLAUDE.md hierarchy deterministically inside workspace.",
  },
  {
    id: "guard.secretScrubber",
    category: "guard",
    title: "Tool output secret scrubbing",
    description: "Redacts API keys, GitHub tokens, and private key blocks before returning output to LLM.",
  },
  {
    id: "guard.loopBreaker",
    category: "guard",
    title: "Repeated failing tool loop termination",
    description: "Blocks infinite identical tool call loops cleanly after MAX_IDENTICAL_REPEATS threshold.",
  },
  {
    id: "router.toolSearch",
    category: "router",
    title: "Dynamic tool catalog search & activation",
    description: "Matches domain queries (ast/git/db/browser) and stays within active token budgets.",
  },
  {
    id: "lsp.tsMarkers",
    category: "lsp",
    title: "TypeScript AST & compiler diagnostics",
    description: "Detects real TypeScript type errors and extracts top-level AST symbols accurately.",
  },
];

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { resolveActiveCwd } from "../../../../tools/src/fs/workspace/paths";
import { registerGuardedTool } from "../../../../tools/src/common/toolSafety";
import { runSearchSubagentQuery } from "./query";

/**
 * Mirrors VS Code Copilot Chat `SearchSubagentTool`: performs fast multi-signal read-only
 * repository discovery (symbols + file paths + line matches) returning compact grounded digests.
 */
export function registerSearchSubagent(pi: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(pi, {
    name: "searchSubagent",
    label: "Search codebase subagent",
    description:
      "Fast read-only research subagent that combines symbol lookup, file matching, and pattern grep to return concise grounded file#Lline results without polluting context.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Keywords or symbol names to search across the codebase" },
        queries: { type: "array", items: { type: "string" }, description: "Optional additional search angles to run in parallel" },
        paths: { type: "array", items: { type: "string" }, description: "Optional subdirectories to scan in parallel" },
        pattern: { type: "string", description: "Optional exact regex pattern to match line contents" },
        maxHits: { type: "number", description: "Max line hits to return (default 25)" },
      },
      required: ["query"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const query = String(params.query ?? "").trim();
      if (!query) throw new Error("'query' is required.");
      const pattern = typeof params.pattern === "string" ? params.pattern : undefined;
      const maxHits = Math.max(1, Math.min(60, Number(params.maxHits ?? 25)));
      const paths = Array.isArray(params.paths) ? params.paths.map((p) => String(p)) : undefined;
      const queries = Array.isArray(params.queries) ? params.queries.map((q) => String(q)) : undefined;
      const res = await runSearchSubagentQuery(activeCwd, query, pattern, maxHits, paths, queries);
      return {
        content: [
          {
            type: "text",
            text: `<searchResults query="${query}">\n${JSON.stringify(res, null, 2)}\n</searchResults>`,
          },
        ],
        details: { ok: true, ...res },
      };
    },
  });
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getBrainController } from "../../brain";
import { resolveActiveCwd } from "../../tools/fs/workspace/paths";
import { registerGuardedTool } from "../../tools/common/toolSafety";
import { buildSubagentFirewallDigest } from "../common/contextFirewall";
import { runSearchSubagentQuery } from "./query";

/**
 * Mirrors VS Code Copilot Chat `SearchSubagentTool`: performs fast multi-signal read-only
 * repository discovery (symbols + file paths + line matches) returning compact grounded digests.
 */
export function registerSearchSubagent(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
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
    execute: async (toolCallId, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const query = String(params.query ?? "").trim();
      if (!query) throw new Error("'query' is required.");
      const pattern = typeof params.pattern === "string" ? params.pattern : undefined;
      const maxHits = Math.max(1, Math.min(60, Number(params.maxHits ?? 25)));
      const paths = Array.isArray(params.paths) ? params.paths.map((p) => String(p)) : undefined;
      const queries = Array.isArray(params.queries) ? params.queries.map((q) => String(q)) : undefined;
      const sessionId = (ctx as { sessionManager?: { getSessionId?: () => string }; sessionId?: string } | undefined)?.sessionManager?.getSessionId?.()
        ?? (ctx as { sessionId?: string } | undefined)?.sessionId
        ?? "default";
      const controller = getBrainController();
      const ledgerId = `search:${sessionId}:${toolCallId}:${Date.now().toString(36)}`;
      controller?.delegationLedger.start({ id: ledgerId, sessionId, role: "explorer", goal: query });
      try {
        const res = await runSearchSubagentQuery(activeCwd, query, pattern, maxHits, paths, queries);
        controller?.delegationLedger.finish(ledgerId, { status: "completed" });
        const digest = buildSubagentFirewallDigest({
          taskId: ledgerId,
          sessionId,
          role: "explorer",
          status: "completed",
          outcome: `Search matched ${res.files.length} file(s) and ${res.matches.length} snippet(s) for '${query}'.`,
          filesTouched: res.files,
        });
        return {
          content: [
            {
              type: "text",
              text: `<searchResults query="${query}">\n${JSON.stringify(res, null, 2)}\n</searchResults>`,
            },
          ],
          details: { ok: true, firewallDigest: digest, ...res },
        };
      } catch (err) {
        controller?.delegationLedger.finish(ledgerId, {
          status: "failed",
          error: err instanceof Error ? err.message : String(err),
        });
        throw err;
      }
    },
  });
}

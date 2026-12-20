/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../mainAgent/core/hostPaths";
import { buildWorkspaceRepoMap, queryWorkspaceImpact, queryWorkspaceSymbols } from "../context/repoMap";
import { resolveActiveCwd } from "./fs/paths";
import { registerGuardedTool } from "./toolSafety";

export interface RepoMapToolsConfig {
  cwd?: string;
}

export default function appRepoMapTools(config: RepoMapToolsConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? defaultAgentWorkspaceDir());

  return (pi: ExtensionAPI) => {
    const api = pi as unknown as {
      registerTool?: (def: unknown) => void;
    };
    if (typeof api.registerTool !== "function") return;

    api.registerTool({
      name: "workspace_repomap",
      label: "Workspace RepoMap & Symbols",
      description:
        "Builds a PageRank dependency map of the codebase or searches AST/regex symbol definitions across source files.",
      executionMode: "parallel",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Optional symbol or file query to search for; omit for top ranked module map.",
          },
          maxFiles: {
            type: "number",
            description: "Maximum number of top ranked files or symbols to return (default 30).",
          },
        },
      },
      execute: async (_toolCallId: string, params: unknown, _signal?: unknown, _onUpdate?: unknown, ctx?: unknown) => {
        const activeCwd = resolveActiveCwd(baseCwd, ctx);
        const input = (params ?? {}) as { query?: unknown; maxFiles?: unknown };
        const query = typeof input.query === "string" ? input.query.trim() : "";
        const maxFiles = typeof input.maxFiles === "number" && Number.isFinite(input.maxFiles)
          ? Math.max(1, Math.min(100, Math.floor(input.maxFiles)))
          : 30;

        try {
          if (query) {
            const symbols = await queryWorkspaceSymbols(activeCwd, query, maxFiles * 2);
            const text = symbols.length
              ? symbols.map((s) => `${s.file}:${s.line} [${s.kind}] ${s.name} — ${s.signature}`).join("\n")
              : `No matching symbols found for "${query}".`;
            return {
              content: [{ type: "text" as const, text }],
              details: { ok: true, count: symbols.length },
            };
          }
          const { summaryText, files } = await buildWorkspaceRepoMap(activeCwd, maxFiles);
          return {
            content: [{ type: "text" as const, text: summaryText || "No source files indexed." }],
            details: { ok: true, fileCount: files.length },
          };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return {
            content: [{ type: "text" as const, text: `workspace_repomap error: ${message}` }],
            details: { ok: false, error: message },
          };
        }
      },
    });

    registerGuardedTool(pi, {
      name: "impactAnalysis",
      label: "Pre-edit impact analysis",
      description:
        "Inspect callers, imports, API routes, and DB tables linked to a symbol, file, or endpoint before editing.",
      access: "readonly",
      parameters: {
        type: "object",
        properties: {
          target: { type: "string", description: "Symbol name, API path, or DB table name to trace" },
          fromFile: { type: "string", description: "Optional workspace-relative source file filter" },
          extraRoots: {
            type: "array",
            items: { type: "string" },
            description: "Optional additional workspace roots",
          },
          limit: { type: "number", description: "Maximum dependency edges to return (default 50)" },
        },
      },
      execute: async (_toolCallId, params, _signal, _onUpdate, ctx) => {
        const activeCwd = resolveActiveCwd(baseCwd, ctx);
        const target = typeof params.target === "string" ? params.target.trim() : undefined;
        const fromFile = typeof params.fromFile === "string" ? params.fromFile.trim() : undefined;
        if (!target && !fromFile) {
          throw new Error("impactAnalysis requires 'target' or 'fromFile'.");
        }
        const extraRoots = Array.isArray(params.extraRoots)
          ? params.extraRoots.filter((r): r is string => typeof r === "string" && r.trim().length > 0)
          : [];
        const limit = typeof params.limit === "number" && Number.isFinite(params.limit) ? params.limit : 50;
        const report = await queryWorkspaceImpact(activeCwd, { target, fromFile, extraRoots, limit });
        const summary = [
          `Impact report for "${report.target || fromFile}":`,
          `- Impacted files (${report.impactedFiles.length}): ${report.impactedFiles.slice(0, 15).join(", ") || "none"}`,
          `- API routes (${report.apiRoutes.length}): ${report.apiRoutes.join(", ") || "none"}`,
          `- DB tables (${report.dbTables.length}): ${report.dbTables.join(", ") || "none"}`,
          `- Total dependency edges: ${report.edges.length}`,
        ].join("\n");
        return {
          content: [{ type: "text" as const, text: `${summary}\n\n${JSON.stringify(report.edges.slice(0, limit), null, 2)}` }],
          details: { ok: true, ...report },
        };
      },
    });
  };
}

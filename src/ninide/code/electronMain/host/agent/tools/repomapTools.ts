/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../mainAgent/core/hostPaths";
import { buildWorkspaceRepoMap, queryWorkspaceSymbols } from "../../../ipc/repomap";

export interface RepoMapToolsConfig {
  cwd?: string;
}

export default function ninIDERepoMapTools(config: RepoMapToolsConfig = {}): ExtensionFactory {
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
      execute: async (_toolCallId: string, params: unknown) => {
        const input = (params ?? {}) as { query?: unknown; maxFiles?: unknown };
        const query = typeof input.query === "string" ? input.query.trim() : "";
        const maxFiles = typeof input.maxFiles === "number" && Number.isFinite(input.maxFiles)
          ? Math.max(1, Math.min(100, Math.floor(input.maxFiles)))
          : 30;

        try {
          if (query) {
            const symbols = await queryWorkspaceSymbols(baseCwd, query, maxFiles * 2);
            const text = symbols.length
              ? symbols.map((s) => `${s.file}:${s.line} [${s.kind}] ${s.name} — ${s.signature}`).join("\n")
              : `No matching symbols found for "${query}".`;
            return {
              content: [{ type: "text" as const, text }],
              details: { ok: true, count: symbols.length },
            };
          }
          const { summaryText, files } = await buildWorkspaceRepoMap(baseCwd, maxFiles);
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
  };
}

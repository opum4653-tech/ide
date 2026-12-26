/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { relative, resolve } from "node:path";
import { peekBrainStorage } from "../../../brain/runtimeStore";
import { resolveCanonicalRootIdentity } from "../../../../../../code/electronMain/host/search/rootIdentity";
import { registerGuardedTool } from "../../common/toolSafety";
import { resolveActiveCwd } from "../../fs/workspace/paths";
import { createWorkspaceTsContext, offsetToLineCol } from "./program";

export interface WorkspaceSymbolMatch {
  name: string;
  kind: string;
  containerName?: string;
  file: string;
  startLine: number;
  endLine: number;
}

export function searchWorkspaceTsSymbols(
  baseCwd: string,
  symbolName: string,
  maxResults = 30,
): WorkspaceSymbolMatch[] {
  const query = symbolName.trim();
  if (!query) return [];
  const limit = Math.max(1, Math.min(80, maxResults));
  const identity = resolveCanonicalRootIdentity(baseCwd);
  const absRoot = identity.canonicalRootPath;

  // Fast indexed multi-language symbol lookup via persistent SQLite FTS5 store when available
  const codebaseStore = peekBrainStorage()?.codebase;
  if (codebaseStore) {
    const indexed = codebaseStore.searchSymbols({ rootKeys: [identity.rootKey], query, limit });
    if (indexed.length > 0) {
      return indexed.map((s) => ({
        name: s.name,
        kind: s.kind,
        ...(s.containerName ? { containerName: s.containerName } : {}),
        file: s.relPath,
        startLine: s.startLine,
        endLine: s.endLine,
      }));
    }
  }

  const { service, program } = createWorkspaceTsContext(baseCwd);
  const raw = service.getNavigateToItems(query, limit * 2, undefined, true);
  const results: WorkspaceSymbolMatch[] = [];
  const seen = new Set<string>();

  for (const item of raw) {
    if (results.length >= limit) break;
    const absFile = resolve(item.fileName);
    const rel = relative(absRoot, absFile).replace(/\\/g, "/");
    if (rel.startsWith("..") || rel.includes("node_modules/")) continue;

    const sf = program.getSourceFile(absFile);
    const startLc = sf ? offsetToLineCol(sf, item.textSpan.start) : { line: 1, character: 1 };
    const endLc = sf
      ? offsetToLineCol(sf, item.textSpan.start + item.textSpan.length)
      : startLc;
    const key = `${absFile}:${startLc.line}:${item.name}:${item.kind}`;
    if (seen.has(key)) continue;
    seen.add(key);

    results.push({
      name: item.name,
      kind: item.kind,
      ...(item.containerName ? { containerName: item.containerName } : {}),
      file: rel || absFile,
      startLine: startLc.line,
      endLine: Math.max(startLc.line, endLc.line),
    });
  }

  return results;
}

export function registerAstWorkspaceSymbolTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "workspaceSymbols",
    label: "Search workspace symbols",
    description:
      "Search classes, functions, interfaces, types, methods, and exported symbols across the entire TypeScript/JavaScript workspace.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        symbolName: { type: "string", description: "Symbol name or partial substring to search for" },
        maxResults: { type: "number", description: "Maximum symbol matches to return (default 25)" },
      },
      required: ["symbolName"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const symbolName = String(params.symbolName ?? "").trim();
      if (!symbolName) throw new Error("'symbolName' is required.");
      const maxResults = typeof params.maxResults === "number" ? params.maxResults : 25;
      const matches = searchWorkspaceTsSymbols(activeCwd, symbolName, maxResults);
      const text = matches.length === 0
        ? `No workspace symbols found matching "${symbolName}".`
        : matches
            .map(
              (m) =>
                `- ${m.name} [${m.kind}]${m.containerName ? ` in ${m.containerName}` : ""} -> ${m.file}:${m.startLine}-${m.endLine}`,
            )
            .join("\n");
      return {
        content: [{ type: "text", text }],
        details: { ok: true, count: matches.length, matches },
      };
    },
  });
}

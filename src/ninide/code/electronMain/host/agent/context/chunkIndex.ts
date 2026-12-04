/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { registerGuardedTool } from "../tools/toolSafety";

const IGNORED_DIRS = new Set([".git", "node_modules", "dist", "build", "out", ".next", "target", ".turbo"]);
const CODE_EXT_RE = /\.(ts|tsx|js|jsx|mjs|cjs|py|rs|go|java|kt|c|cpp|h|hpp|css|md)$/i;
const CHUNK_LINES = 32;
const CHUNK_OVERLAP = 8;

export interface RankedCodeChunk {
  file: string;
  startLine: number;
  endLine: number;
  score: number;
  snippet: string;
}

function tokenizeIdentifierAware(text: string): string[] {
  const expanded = text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_./\\:-]+/g, " ")
    .toLowerCase();
  return expanded
    .split(/[^a-z0-9]+/)
    .filter((tok) => tok.length >= 2);
}

async function gatherCodeFiles(dir: string, out: string[], maxFiles: number): Promise<void> {
  if (out.length >= maxFiles) return;
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (out.length >= maxFiles) break;
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      await gatherCodeFiles(full, out, maxFiles);
    } else if (entry.isFile() && CODE_EXT_RE.test(entry.name)) {
      out.push(full);
    }
  }
}

/**
 * Mirrors VS Code Copilot Chat `CodebaseTool` / `workspaceChunkSearch`: splits source files
 * into overlapping identifier-tokenized chunks and returns top BM25-like relevance matches.
 */
export async function querySemanticCodeChunks(
  baseCwd: string,
  query: string,
  maxChunks = 10,
  scopeDir?: string,
): Promise<RankedCodeChunk[]> {
  const queryTokens = [...new Set(tokenizeIdentifierAware(query))];
  if (queryTokens.length === 0) return [];

  const searchRoot = scopeDir?.trim() ? join(baseCwd, scopeDir.trim()) : baseCwd;
  const files: string[] = [];
  await gatherCodeFiles(searchRoot, files, 500);

  const candidates: Array<{ file: string; startLine: number; endLine: number; snippet: string; tokens: string[] }> = [];
  const docFreq = new Map<string, number>();

  for (const abs of files) {
    const body = await readFile(abs, "utf8").catch(() => "");
    if (!body || body.length > 200_000) continue;
    const rel = relative(baseCwd, abs).replace(/\\/g, "/");
    const lines = body.split(/\r?\n/);

    for (let start = 0; start < lines.length; start += Math.max(1, CHUNK_LINES - CHUNK_OVERLAP)) {
      const slice = lines.slice(start, start + CHUNK_LINES);
      const snippet = slice.join("\n").trimEnd();
      if (!snippet.trim()) continue;
      const tokens = tokenizeIdentifierAware(`${rel}\n${snippet}`);
      if (!queryTokens.some((qt) => tokens.includes(qt))) continue;

      const unique = new Set(tokens);
      for (const qt of queryTokens) {
        if (unique.has(qt)) docFreq.set(qt, (docFreq.get(qt) ?? 0) + 1);
      }
      candidates.push({
        file: rel,
        startLine: start + 1,
        endLine: Math.min(lines.length, start + slice.length),
        snippet: snippet.slice(0, 1400),
        tokens,
      });
      if (start + CHUNK_LINES >= lines.length) break;
    }
  }

  const totalDocs = Math.max(1, candidates.length);
  const scored: RankedCodeChunk[] = candidates.map((c) => {
    const counts = new Map<string, number>();
    for (const tok of c.tokens) counts.set(tok, (counts.get(tok) ?? 0) + 1);
    let score = 0;
    for (const qt of queryTokens) {
      const tf = counts.get(qt) ?? 0;
      if (tf === 0) continue;
      const df = docFreq.get(qt) ?? 1;
      const idf = Math.log(1 + (totalDocs - df + 0.5) / (df + 0.5));
      const tfNorm = (tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * (c.tokens.length / 120)));
      score += idf * tfNorm;
    }
    return {
      file: c.file,
      startLine: c.startLine,
      endLine: c.endLine,
      score: Number(score.toFixed(3)),
      snippet: c.snippet,
    };
  });

  scored.sort((a, b) => b.score - a.score || a.file.localeCompare(b.file));
  return scored.slice(0, maxChunks);
}

export function registerCodebaseSearchTool(pi: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(pi, {
    name: "codebaseSearch",
    label: "Semantic codebase chunk search",
    description:
      "Rank and return the most relevant code chunks across the workspace using identifier-aware semantic scoring (Copilot Codebase tool equivalent).",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Concept, symbol, or natural language description to locate" },
        scopeDir: { type: "string", description: "Optional workspace-relative subdirectory to scope the search" },
        maxChunks: { type: "number", description: "Maximum chunks to return (default 10)" },
      },
      required: ["query"],
    },
    execute: async (_id, params) => {
      const query = String(params.query ?? "").trim();
      if (!query) throw new Error("'query' is required.");
      const scopeDir = typeof params.scopeDir === "string" ? params.scopeDir : undefined;
      const maxChunks = Math.max(1, Math.min(25, Number(params.maxChunks ?? 10)));
      const chunks = await querySemanticCodeChunks(baseCwd, query, maxChunks, scopeDir);
      return {
        content: [
          {
            type: "text",
            text: chunks.length > 0
              ? JSON.stringify({ query, count: chunks.length, chunks }, null, 2)
              : `No matching code chunks found for "${query}".`,
          },
        ],
        details: { ok: true, count: chunks.length, chunks },
      };
    },
  });
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { peekBrainStorage } from "../../../../platform/agent/node/brain/runtimeStore";
import { resolveCanonicalRootIdentity } from "../search/rootIdentity";
import { getUnifiedSearchEngine } from "../search/searchEngine";
import { getCodebaseIndexer } from "./codebaseIndexer";
import { resolveActiveCwd } from "../../../../platform/agent/node/tools/fs/workspace/paths";
import { registerGuardedTool } from "../../../../platform/agent/node/tools/common/toolSafety";

const CODE_EXT_RE = /\.(ts|tsx|js|jsx|mjs|cjs|py|rs|go|java|kt|c|cpp|h|hpp|css|md)$/i;
const CHUNK_LINES = 32;
const CHUNK_OVERLAP = 8;
const MAX_STREAM_CANDIDATES = 400;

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

/**
 * Mirrors VS Code Copilot Chat `CodebaseTool` / `workspaceChunkSearch`: splits source files
 * into overlapping identifier-tokenized chunks and returns top BM25-like relevance matches.
 */
export async function querySemanticCodeChunks(
  baseCwd: string,
  query: string,
  maxChunks = 10,
  scopeDir?: string,
  extraRoots: readonly string[] = [],
): Promise<RankedCodeChunk[]> {
  const roots = [baseCwd, ...extraRoots].map((r) => resolve(r));
  const store = peekBrainStorage()?.codebase;
  if (store) {
    const indexer = getCodebaseIndexer();
    for (const root of roots) {
      const rootKey = resolveCanonicalRootIdentity(root).rootKey;
      if (!store.hasIndexedFiles(rootKey)) {
        // Trigger background indexing without blocking the search call
        void indexer.indexWorkspaceRoot(root, { watch: true }).catch(() => undefined);
      }
    }
    const hybridHits = indexer.searchHybrid(roots, query, maxChunks, scopeDir);
    if (hybridHits.length > 0) {
      return hybridHits.map((h) => ({
        file: h.relPath,
        startLine: h.startLine,
        endLine: h.endLine,
        score: h.score,
        snippet: h.content,
      }));
    }
  }

  // Delegate to Search Brain (Path + Trigram + Live Ripgrep) immediately while chunk/AST index warms
  const searchEngine = getUnifiedSearchEngine();
  const brainRes = await searchEngine.searchBrain({
    cwd: resolve(baseCwd),
    query,
    paths: scopeDir?.trim() ? [scopeDir.trim()] : undefined,
    maxResults: maxChunks,
    verifyOnDisk: true,
  });
  if (brainRes.hits.length > 0) {
    return brainRes.hits.slice(0, maxChunks).map((h) => ({
      file: h.file,
      startLine: h.line,
      endLine: h.endLine,
      score: h.score,
      snippet: h.snippet,
    }));
  }

  // Stream via UnifiedSearchEngine PathIndex without any 500-file walk cutoff
  const queryTokens = [...new Set(tokenizeIdentifierAware(query))];
  if (queryTokens.length === 0) return [];

  const cleanScope = scopeDir?.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "") ?? "";
  const candidates: Array<{ file: string; startLine: number; endLine: number; snippet: string; overlap: number; tokens: string[] }> = [];
  const docFreq = new Map<string, number>();

  for (const root of roots) {
    const ws = searchEngine.getOrCreateWorkspace(root);
    await ws.pathIndex.ensureBuilt();
    let batch: string[] = [];

    const processBatch = async (rels: string[]) => {
      const bodies = await Promise.all(
        rels.map(async (rel) => {
          const abs = join(ws.canonicalRootPath, rel);
          const body = await readFile(abs, "utf8").catch(() => "");
          return { rel, body };
        }),
      );
      for (const { rel, body } of bodies) {
        if (!body || body.length > 200_000) continue;
        const lines = body.split(/\r?\n/);
        for (let start = 0; start < lines.length; start += Math.max(1, CHUNK_LINES - CHUNK_OVERLAP)) {
          const slice = lines.slice(start, start + CHUNK_LINES);
          const snippet = slice.join("\n").trimEnd();
          if (!snippet.trim()) continue;
          const tokens = tokenizeIdentifierAware(`${rel}\n${snippet}`);
          let overlap = 0;
          const unique = new Set(tokens);
          for (const qt of queryTokens) {
            if (unique.has(qt)) {
              overlap += 1;
              docFreq.set(qt, (docFreq.get(qt) ?? 0) + 1);
            }
          }
          if (overlap === 0) {
            if (start + CHUNK_LINES >= lines.length) break;
            continue;
          }
          candidates.push({
            file: rel,
            startLine: start + 1,
            endLine: Math.min(lines.length, start + slice.length),
            snippet: snippet.slice(0, 1400),
            overlap,
            tokens,
          });
          if (candidates.length > MAX_STREAM_CANDIDATES * 2) {
            candidates.sort((a, b) => b.overlap - a.overlap || a.file.localeCompare(b.file));
            candidates.length = MAX_STREAM_CANDIDATES;
          }
          if (start + CHUNK_LINES >= lines.length) break;
        }
      }
    };

    for await (const rel of ws.pathIndex.streamLiveRelPaths()) {
      if (!CODE_EXT_RE.test(rel)) continue;
      if (cleanScope && !rel.startsWith(`${cleanScope}/`) && rel !== cleanScope) continue;
      batch.push(rel);
      if (batch.length >= 32) {
        await processBatch(batch);
        batch = [];
      }
    }
    if (batch.length > 0) {
      await processBatch(batch);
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

export function registerCodebaseSearchTool(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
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
        extraRoots: {
          type: "array",
          items: { type: "string" },
          description: "Optional additional workspace root directories to search",
        },
        maxChunks: { type: "number", description: "Maximum chunks to return (default 10)" },
      },
      required: ["query"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const query = String(params.query ?? "").trim();
      if (!query) throw new Error("'query' is required.");
      const scopeDir = typeof params.scopeDir === "string" ? params.scopeDir : undefined;
      const extraRoots = Array.isArray(params.extraRoots)
        ? params.extraRoots.filter((r): r is string => typeof r === "string" && r.trim().length > 0)
        : [];
      const maxChunks = Math.max(1, Math.min(25, Number(params.maxChunks ?? 10)));
      const chunks = await querySemanticCodeChunks(activeCwd, query, maxChunks, scopeDir, extraRoots);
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

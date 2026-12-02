/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { queryWorkspaceSymbols } from "../../../ipc/repomap";
import { querySemanticCodeChunks, type RankedCodeChunk } from "../context/chunkIndex";
import { registerGuardedTool } from "../toolSafety";

const IGNORED_DIRS = new Set([".git", "node_modules", "dist", "build", "out", ".next", "target", ".turbo"]);
const TEXT_EXT_RE = /\.(ts|tsx|js|jsx|mjs|cjs|json|md|css|scss|html|py|rs|go|java|kt|c|cpp|h|hpp|yml|yaml|toml)$/i;

interface LineHit {
  file: string;
  line: number;
  preview: string;
}

async function collectFiles(root: string, dir: string, out: string[], maxFiles: number): Promise<void> {
  if (out.length >= maxFiles) return;
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (out.length >= maxFiles) break;
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      await collectFiles(root, full, out, maxFiles);
    } else if (entry.isFile() && TEXT_EXT_RE.test(entry.name)) {
      out.push(full);
    }
  }
}

export async function runSearchSubagentQuery(
  baseCwd: string,
  query: string,
  pattern?: string,
  maxHits = 25,
): Promise<{
  files: string[];
  symbols: Array<{ name: string; kind: string; file: string; line: number }>;
  matches: LineHit[];
  chunks: RankedCodeChunk[];
}> {
  const tokens = query
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  const [symbolHits, chunks, allFiles] = await Promise.all([
    queryWorkspaceSymbols(baseCwd, query, 15).catch(() => []),
    querySemanticCodeChunks(baseCwd, query, 6).catch(() => []),
    (async () => {
      const list: string[] = [];
      await collectFiles(baseCwd, baseCwd, list, 600);
      return list;
    })(),
  ]);

  const fileMatches = allFiles
    .map((f) => relative(baseCwd, f).replace(/\\/g, "/"))
    .filter((rel) => tokens.length > 0 && tokens.some((tok) => rel.toLowerCase().includes(tok)))
    .slice(0, 15);

  const searchRe = pattern?.trim()
    ? new RegExp(pattern.trim(), "i")
    : tokens.length > 0
      ? new RegExp(tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "i")
      : null;

  const matches: LineHit[] = [];
  if (searchRe) {
    for (const abs of allFiles) {
      if (matches.length >= maxHits) break;
      const body = await readFile(abs, "utf8").catch(() => "");
      if (!body || body.length > 250_000) continue;
      const lines = body.split(/\r?\n/);
      const rel = relative(baseCwd, abs).replace(/\\/g, "/");
      for (let i = 0; i < lines.length; i += 1) {
        if (searchRe.test(lines[i]!)) {
          matches.push({
            file: rel,
            line: i + 1,
            preview: lines[i]!.trim().slice(0, 160),
          });
          if (matches.length >= maxHits) break;
        }
      }
    }
  }

  const combinedFiles = [
    ...new Set([
      ...fileMatches,
      ...matches.map((m) => m.file),
      ...chunks.map((c) => c.file),
    ]),
  ].slice(0, 15);

  return {
    files: combinedFiles,
    symbols: symbolHits.slice(0, 15).map((s) => ({
      name: s.name,
      kind: s.kind,
      file: s.file,
      line: s.line,
    })),
    matches,
    chunks,
  };
}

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
        pattern: { type: "string", description: "Optional exact regex pattern to match line contents" },
        maxHits: { type: "number", description: "Max line hits to return (default 25)" },
      },
      required: ["query"],
    },
    execute: async (_id, params) => {
      const query = String(params.query ?? "").trim();
      if (!query) throw new Error("'query' is required.");
      const pattern = typeof params.pattern === "string" ? params.pattern : undefined;
      const maxHits = Math.max(1, Math.min(60, Number(params.maxHits ?? 25)));
      const res = await runSearchSubagentQuery(baseCwd, query, pattern, maxHits);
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

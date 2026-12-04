/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readdir, readFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { queryWorkspaceSymbols } from "../../../ipc/repomap";
import { isPathWithin } from "../../hostModules/core/hostPaths";
import { querySemanticCodeChunks, type RankedCodeChunk } from "../../extensions/context/chunkIndex";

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
  paths?: readonly string[],
  queries?: readonly string[],
): Promise<{
  files: string[];
  symbols: Array<{ name: string; kind: string; file: string; line: number }>;
  matches: LineHit[];
  chunks: RankedCodeChunk[];
}> {
  const allQueries = [query, ...(queries ?? [])].map((q) => q.trim()).filter(Boolean);
  const tokens = [
    ...new Set(
      allQueries
        .join(" ")
        .toLowerCase()
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2),
    ),
  ];

  const resolvedBase = resolve(baseCwd);
  const rawRoots = (paths && paths.length > 0 ? paths : ["."]).map((p) => resolve(resolvedBase, p));
  for (const r of rawRoots) {
    if (!isPathWithin(resolvedBase, r)) {
      throw new Error(`Search path escapes workspace root: ${r}`);
    }
  }
  const searchRoots = rawRoots;
  const perRootLimit = Math.max(200, Math.floor(1200 / searchRoots.length));

  const [symbolLists, chunkLists, fileLists] = await Promise.all([
    Promise.all(allQueries.map((q) => queryWorkspaceSymbols(baseCwd, q, 15).catch(() => []))),
    Promise.all(allQueries.map((q) => querySemanticCodeChunks(baseCwd, q, 6).catch(() => []))),
    Promise.all(
      searchRoots.map(async (root) => {
        const list: string[] = [];
        await collectFiles(baseCwd, root, list, perRootLimit);
        return list;
      }),
    ),
  ]);

  const symbolHits = symbolLists.flat();
  const chunks = chunkLists.flat();
  const allFiles = [...new Set(fileLists.flat())];

  const fileMatches = allFiles
    .map((f) => relative(baseCwd, f).replace(/\\/g, "/"))
    .filter((rel) => tokens.length > 0 && tokens.some((tok) => rel.toLowerCase().includes(tok)))
    .slice(0, 15);

  let searchRe: RegExp | null = null;
  if (pattern?.trim()) {
    const trimmedPat = pattern.trim();
    if (trimmedPat.length > 500) {
      throw new Error("Search pattern exceeds maximum length of 500 characters.");
    }
    try {
      searchRe = new RegExp(trimmedPat, "i");
    } catch (err) {
      throw new Error(`Invalid search regex pattern '${trimmedPat}': ${err instanceof Error ? err.message : String(err)}`);
    }
  } else if (tokens.length > 0) {
    searchRe = new RegExp(tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "i");
  }

  const matches: LineHit[] = [];
  if (searchRe) {
    const SCAN_BATCH = 16;
    for (let offset = 0; offset < allFiles.length; offset += SCAN_BATCH) {
      if (matches.length >= maxHits) break;
      const batch = allFiles.slice(offset, offset + SCAN_BATCH);
      const bodies = await Promise.all(
        batch.map(async (abs) => ({
          abs,
          body: await readFile(abs, "utf8").catch(() => ""),
        })),
      );
      for (const { abs, body } of bodies) {
        if (matches.length >= maxHits) break;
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

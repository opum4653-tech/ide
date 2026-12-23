/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { resolve } from "node:path";
import { isPathWithin } from "../../../src/core/hostPaths";
import type { RankedCodeChunk } from "../../../../../../src/app/code/electronMain/host/context/chunkIndex";
import { getUnifiedSearchEngine } from "../../../../../../src/app/code/electronMain/host/search/searchEngine";
import type { IndexCoverage, SearchIntent } from "../../../../../../src/app/code/electronMain/host/search/types";

interface LineHit {
  file: string;
  line: number;
  preview: string;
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
  intent?: SearchIntent;
  coverage?: IndexCoverage;
  stoppedReason?: string;
}> {
  const resolvedBase = resolve(baseCwd);
  const cleanPaths = (paths ?? []).map((p) => p.trim()).filter(Boolean);
  for (const p of cleanPaths) {
    const abs = resolve(resolvedBase, p);
    if (!isPathWithin(resolvedBase, abs)) {
      throw new Error(`Search path escapes workspace root: ${p}`);
    }
  }

  if (pattern?.trim()) {
    const trimmedPat = pattern.trim();
    if (trimmedPat.length > 500) {
      throw new Error("Search pattern exceeds maximum length of 500 characters.");
    }
    try {
      new RegExp(trimmedPat, "i");
    } catch (err) {
      throw new Error(
        `Invalid search regex pattern '${trimmedPat}': ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  const res = await getUnifiedSearchEngine().searchBrain({
    cwd: resolvedBase,
    query,
    queries,
    pattern,
    paths: cleanPaths,
    maxResults: maxHits,
    verifyOnDisk: true,
  });

  const matches: LineHit[] = res.hits
    .filter((h) => h.matchType !== "file_match" && h.snippet)
    .slice(0, maxHits)
    .map((h) => ({
      file: h.file,
      line: h.line,
      preview: h.snippet.slice(0, 180),
    }));

  const chunks: RankedCodeChunk[] = res.hits
    .filter((h) => h.snippet)
    .slice(0, 12)
    .map((h) => ({
      file: h.file,
      startLine: h.line,
      endLine: h.endLine,
      score: h.score,
      snippet: h.snippet,
    }));

  const symbols = res.symbols.slice(0, 15).map((s) => ({
    name: s.name,
    kind: s.kind,
    file: s.file,
    line: s.line,
  }));

  return {
    files: res.files.slice(0, 15),
    symbols,
    matches,
    chunks,
    intent: res.intent,
    coverage: res.coverage,
    stoppedReason: res.stoppedReason,
  };
}

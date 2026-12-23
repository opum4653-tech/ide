/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { SearchHit } from "./types";

const MAX_VERIFY_FILE_BYTES = 512_000;

export interface VerificationSummary {
  verified: SearchHit[];
  staleSkipped: number;
}

/**
 * Stage 6 — Fresh Filesystem Verification.
 * Confirms every high-priority hit against live disk content & line numbers so
 * deleted files, shifted line offsets, or stale index entries never mislead the agent.
 */
export async function verifySearchHitsOnDisk(
  rawRoot: string,
  hits: readonly SearchHit[],
  maxVerify = 25,
): Promise<VerificationSummary> {
  const root = resolve(rawRoot);
  const toCheck = hits.slice(0, maxVerify);
  const tail = hits.slice(maxVerify);

  // Group hits by file so we only stat/read each candidate file ONCE
  const byFile = new Map<string, SearchHit[]>();
  for (const h of toCheck) {
    const list = byFile.get(h.file) ?? [];
    list.push(h);
    byFile.set(h.file, list);
  }

  const verified: SearchHit[] = [];
  let staleSkipped = 0;

  await Promise.all(
    [...byFile.entries()].map(async ([rel, fileHits]) => {
      const abs = join(root, rel);
      const info = await stat(abs).catch(() => null);
      if (!info || !info.isFile() || info.size > MAX_VERIFY_FILE_BYTES) {
        staleSkipped += fileHits.length;
        return;
      }

      const content = await readFile(abs, "utf8").catch(() => null);
      if (content === null || content.includes("\0")) {
        staleSkipped += fileHits.length;
        return;
      }
      const lines = content.split(/\r?\n/u);

      for (const hit of fileHits) {
        // Pure file match just needs existence + preview of header
        if (hit.matchType === "file_match" && hit.line <= 1 && !hit.snippet) {
          verified.push({
            ...hit,
            line: 1,
            endLine: Math.min(lines.length, 5),
            snippet: lines.slice(0, 3).join("\n").slice(0, 220),
            freshness: "verified_disk",
          });
          continue;
        }

        const expectedIdx = Math.max(0, Math.min(lines.length - 1, hit.line - 1));
        const expectedLine = (lines[expectedIdx] ?? "").trim();
        const probeToken = extractVerificationToken(hit);

        if (!probeToken || expectedLine.includes(probeToken) || expectedLine.toLowerCase().includes(probeToken.toLowerCase())) {
          verified.push({
            ...hit,
            line: expectedIdx + 1,
            endLine: Math.min(lines.length, Math.max(expectedIdx + 1, hit.endLine)),
            snippet: hit.snippet || expectedLine.slice(0, 280),
            freshness: "verified_disk",
          });
          continue;
        }

        // Handle minor line drift (+/- 15 lines) after recent edits without re-indexing
        let relocatedIdx = -1;
        const winStart = Math.max(0, expectedIdx - 15);
        const winEnd = Math.min(lines.length - 1, expectedIdx + 15);
        const lowerProbe = probeToken.toLowerCase();
        for (let i = winStart; i <= winEnd; i += 1) {
          if ((lines[i] ?? "").toLowerCase().includes(lowerProbe)) {
            relocatedIdx = i;
            break;
          }
        }
        if (relocatedIdx >= 0) {
          verified.push({
            ...hit,
            line: relocatedIdx + 1,
            endLine: relocatedIdx + 1,
            snippet: (lines[relocatedIdx] ?? "").trim().slice(0, 280),
            freshness: "verified_disk",
          });
        } else {
          // Snippet/symbol no longer exists at or near recorded location
          staleSkipped += 1;
        }
      }
    }),
  );

  verified.sort((a, b) => b.score - a.score || a.file.localeCompare(b.file) || a.line - b.line);
  return {
    verified: [...verified, ...tail],
    staleSkipped,
  };
}

function extractVerificationToken(hit: SearchHit): string {
  if (hit.symbol && hit.symbol.trim().length >= 3) {
    return hit.symbol.trim();
  }
  const tokens = (hit.snippet || "")
    .match(/[A-Za-z_][A-Za-z0-9_]{3,}/g);
  return tokens?.[0] ?? "";
}

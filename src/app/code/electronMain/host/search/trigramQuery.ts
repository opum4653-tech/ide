/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from "node:fs";
import { copyFile, link, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { minimatch } from "minimatch";

import { peekBrainStorage } from "../../../../../../packages/agents/brain/src/runtimeStore";
import { BinaryBloomFilter } from "./bloomFilter";
import { searchMemoryCoordinator, type MemoryPressureSnapshot } from "./memoryBudget";
import { extractMatchCenteredSnippet, isSensitiveOrBinaryRelPath } from "./ripgrepAdapter";
import {
  extractUniqueLowerTrigramsFromBuffer,
  shardFilesForId,
  writeBinaryTrigramShard,
  type ShardDocMeta,
} from "./trigramCodec";
import type { GrepMatchLine } from "./types";

export const MAX_INDEXABLE_FILE_BYTES = 512_000;
export const MAX_LIVE_GREP_BYTES = 4 * 1024 * 1024;

export interface ShardCatalogDescriptor {
  shardId: number;
  docCount: number;
  shardSha256: string;
  metaSha256: string;
  bloomSha256: string;
  shardBytes: number;
  bloomBytes: number;
  tombstones?: number[];
}

export function bloomMatchesAnyClause(bloom: BinaryBloomFilter, orClauses: number[][]): boolean {
  for (let c = 0; c < orClauses.length; c += 1) {
    const clause = orClauses[c];
    if (!clause) continue;
    let allPresent = true;
    for (let t = 0; t < clause.length; t += 1) {
      const tri = clause[t];
      if (tri === undefined || !bloom.mightContainUint32(tri)) {
        allPresent = false;
        break;
      }
    }
    if (allPresent) return true;
  }
  return false;
}

export async function linkOrCopyFile(srcPath: string, destPath: string): Promise<void> {
  if (!existsSync(srcPath)) return;
  try {
    await link(srcPath, destPath);
  } catch {
    await copyFile(srcPath, destPath);
  }
}

export function buildPathAllowedFilter(subPath?: string, glob?: string): (relPath: string) => boolean {
  const subPrefix = subPath ? subPath.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").toLowerCase() : "";
  const globPat = glob ? (glob.includes("/") ? glob : `**/${glob}`).replace(/^(!?)(?:\.\/)+/, "$1") : "";

  return (relPath: string): boolean => {
    const lower = relPath.toLowerCase();
    if (subPrefix && !lower.startsWith(`${subPrefix}/`) && lower !== subPrefix) return false;
    if (globPat) {
      if (globPat.startsWith("!")) {
        if (minimatch(lower, globPat.slice(1).toLowerCase(), { dot: true, nocase: true })) return false;
      } else if (!minimatch(lower, globPat.toLowerCase(), { dot: true, nocase: true })) {
        return false;
      }
    }
    return true;
  };
}

export interface LineMatchSpan {
  start: number;
  end: number;
}

export function findExactLineMatchSpan(
  line: string,
  pattern: string,
  literal: boolean,
  ignoreCase: boolean,
): LineMatchSpan | null {
  if (literal) {
    const idx = ignoreCase ? line.toLowerCase().indexOf(pattern.toLowerCase()) : line.indexOf(pattern);
    return idx >= 0 ? { start: idx, end: idx + pattern.length } : null;
  }
  const re = new RegExp(pattern, ignoreCase ? "i" : "");
  const m = re.exec(line);
  return m ? { start: m.index, end: m.index + m[0].length } : null;
}

export function buildExactLineMatcher(pattern: string, literal: boolean, ignoreCase: boolean): (line: string) => boolean {
  return (line) => findExactLineMatchSpan(line, pattern, literal, ignoreCase) !== null;
}

export async function verifyCandidatesOnDisk(options: {
  canonicalRootPath: string;
  candidates: readonly string[];
  pattern: string;
  literal: boolean;
  ignoreCase: boolean;
  maxMatches: number;
  contextLines: number;
  signal?: AbortSignal;
}): Promise<{ matches: GrepMatchLine[]; truncated: boolean }> {
  const matches: GrepMatchLine[] = [];
  let truncated = false;
  if (options.candidates.length === 0 || options.signal?.aborted) {
    return { matches, truncated };
  }

  const VERIFY_BATCH = 32;

  for (let i = 0; i < options.candidates.length; i += VERIFY_BATCH) {
    if (options.signal?.aborted || matches.filter((m) => !m.isContext).length >= options.maxMatches) break;
    const slice = options.candidates.slice(i, i + VERIFY_BATCH);
    const fileBodies = await Promise.all(
      slice.map(async (rel) => {
        const abs = join(options.canonicalRootPath, rel);
        const text = await readFile(abs, "utf8").catch(() => null);
        return text !== null ? { rel, text } : null;
      }),
    );

    for (const item of fileBodies) {
      if (!item || item.text.includes("\0")) continue;
      const lines = item.text.split(/\r?\n/u);
      let lastEmittedLine = 0;
      for (let lineIdx = 0; lineIdx < lines.length; lineIdx += 1) {
        const lineText = lines[lineIdx] ?? "";
        const span = findExactLineMatchSpan(lineText, options.pattern, options.literal, options.ignoreCase);
        if (!span) continue;

        const currentMatchCount = matches.filter((m) => !m.isContext).length;
        if (currentMatchCount >= options.maxMatches) {
          truncated = true;
          break;
        }

        const lineNum = lineIdx + 1;
        if (options.contextLines > 0) {
          const cStart = Math.max(lastEmittedLine + 1, lineNum - options.contextLines);
          for (let c = cStart; c < lineNum; c += 1) {
            const ctxLine = lines[c - 1] ?? "";
            matches.push({
              file: item.rel,
              line: c,
              text: ctxLine.length > 500 ? `${ctxLine.slice(0, 200)}... [truncated long line]` : ctxLine,
              isContext: true,
            });
            lastEmittedLine = c;
          }
        }
        matches.push({
          file: item.rel,
          line: lineNum,
          text: extractMatchCenteredSnippet(lineText, span.start, span.end, 500, false),
          isContext: false,
        });
        lastEmittedLine = lineNum;
        if (options.contextLines > 0) {
          const cEnd = Math.min(lines.length, lineNum + options.contextLines);
          for (let c = lineNum + 1; c <= cEnd; c += 1) {
            if (findExactLineMatchSpan(lines[c - 1] ?? "", options.pattern, options.literal, options.ignoreCase)) break;
            const ctxLine = lines[c - 1] ?? "";
            matches.push({
              file: item.rel,
              line: c,
              text: ctxLine.length > 500 ? `${ctxLine.slice(0, 200)}... [truncated long line]` : ctxLine,
              isContext: true,
            });
            lastEmittedLine = c;
          }
        }
      }
      if (truncated) break;
    }
  }

  return { matches, truncated };
}

export async function buildTrigramShardBatch(input: {
  relBatch: readonly string[];
  rootKey: string;
  canonicalRootPath: string;
  nextGenDir: string;
  shardId: number;
  shieldSensitive: boolean;
  yieldEveryBatches?: boolean;
  isDisposed: () => boolean;
  signal?: AbortSignal;
}): Promise<{
  descriptor: ShardCatalogDescriptor | null;
  indexedCount: number;
  skippedCount: number;
  liveOnlyRelPaths: string[];
  lastPressure: MemoryPressureSnapshot | null;
}> {
  const docs: ShardDocMeta[] = [];
  const postings = new Map<number, number[]>();
  const discoveryStore = peekBrainStorage()?.discovery;
  const liveOnlyRelPaths: string[] = [];
  let indexedCount = 0;
  let skippedCount = 0;
  let lastPressure: MemoryPressureSnapshot | null = null;
  let idx = 0;

  while (idx < input.relBatch.length) {
    if (input.isDisposed() || input.signal?.aborted) break;
    const ioStart = performance.now();
    const prePressure = searchMemoryCoordinator.samplePressure(0);
    lastPressure = prePressure;
    const sub = input.relBatch.slice(idx, idx + prePressure.recommendedReadBatchSize);
    idx += sub.length;

    const contents = await Promise.all(
      sub.map(async (rel) => {
        if (isSensitiveOrBinaryRelPath(rel, input.shieldSensitive)) {
          return { status: "excluded" as const, rel };
        }
        const abs = join(input.canonicalRootPath, rel);
        const info = await stat(abs).catch(() => null);
        if (!info || !info.isFile()) return { status: "skip" as const, rel };
        if (info.size === 0 || info.size > MAX_INDEXABLE_FILE_BYTES) {
          return { status: "live_only" as const, rel, sizeBytes: info.size, mtimeMs: Math.floor(info.mtimeMs) };
        }
        const buf = await readFile(abs).catch(() => null);
        if (!buf) return { status: "inaccessible" as const, rel };
        return { status: "ok" as const, rel, sizeBytes: info.size, mtimeMs: Math.floor(info.mtimeMs), buf };
      }),
    );

    const nonOkUpdates: Array<{
      relPath: string;
      searchState: "live_only" | "not_applicable";
      lastAccessError?: string;
    }> = [];
    for (const item of contents) {
      if (item.status === "excluded") {
        skippedCount += 1;
        nonOkUpdates.push({ relPath: item.rel, searchState: "not_applicable" });
        continue;
      }
      if (item.status === "live_only") {
        skippedCount += 1;
        if (item.sizeBytes > MAX_INDEXABLE_FILE_BYTES && item.sizeBytes <= MAX_LIVE_GREP_BYTES) {
          liveOnlyRelPaths.push(item.rel);
        }
        nonOkUpdates.push({ relPath: item.rel, searchState: "live_only" });
        continue;
      }
      if (item.status === "inaccessible") {
        skippedCount += 1;
        nonOkUpdates.push({ relPath: item.rel, searchState: "not_applicable", lastAccessError: "EACCES" });
        continue;
      }
      if (item.status !== "ok") {
        skippedCount += 1;
        continue;
      }

      const docId = docs.length;
      docs.push({ relPath: item.rel, sizeBytes: item.sizeBytes, mtimeMs: item.mtimeMs });
      const trigrams = extractUniqueLowerTrigramsFromBuffer(item.buf);
      for (let t = 0; t < trigrams.length; t += 1) {
        const tri = trigrams[t];
        if (tri === undefined) continue;
        let list = postings.get(tri);
        if (!list) {
          list = [];
          postings.set(tri, list);
        }
        list.push(docId);
      }
      indexedCount += 1;
    }

    if (discoveryStore && nonOkUpdates.length > 0) {
      await discoveryStore
        .markFileIndexOutcomesBatch({ rootKey: input.rootKey, outcomes: nonOkUpdates })
        .catch(() => undefined);
    }

    const ioMs = performance.now() - ioStart;
    lastPressure = searchMemoryCoordinator.samplePressure(ioMs);
    if (input.yieldEveryBatches || lastPressure.level !== "normal") {
      await new Promise<void>((r) => setImmediate(r));
    }
  }

  if (docs.length === 0) {
    return { descriptor: null, indexedCount, skippedCount, liveOnlyRelPaths, lastPressure };
  }

  const { shardPath, metaPath, bloomPath } = shardFilesForId(input.nextGenDir, input.shardId);
  const written = await writeBinaryTrigramShard(shardPath, metaPath, docs, postings, bloomPath);
  return {
    descriptor: {
      shardId: input.shardId,
      docCount: docs.length,
      shardSha256: written.shardSha256,
      metaSha256: written.metaSha256,
      bloomSha256: written.bloomSha256,
      shardBytes: written.shardBytes,
      bloomBytes: written.bloomBytes,
    },
    indexedCount,
    skippedCount,
    liveOnlyRelPaths,
    lastPressure,
  };
}

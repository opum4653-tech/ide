/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from "node:fs";
import { open, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * Shared path/ignore re-export helper so search/ modules import storage & fs helpers cleanly.
 */
export { dataRoot } from "@app/storage";
export { loadWorkspaceIgnore } from "../../../../../../packages/agents/tools/src/fs/workspace/paths";
import { BinaryBloomFilter } from "./bloomFilter";
import { atomicWriteWithFsync, sha256Hex } from "./generationStore";

/**
 * Compact binary shard format `TRGM` v1 (Microsoft tgrep / Sourcegraph Zoekt style):
 * Header (32 bytes):
 *   [0..3]   magic "TRGM" (0x4d475254 LE)
 *   [4..7]   version = 1
 *   [8..11]  docCount (uint32)
 *   [12..15] entryCount (uint32, sorted unique trigrams)
 *   [16..19] tableOffset (uint32, byte offset of sorted directory)
 *   [20..23] postingsOffset (uint32, byte offset of LEB128 varint posting lists)
 *   [24..31] reserved (0)
 * Directory entry (16 bytes each, sorted ascending by trigram uint32):
 *   [0..3]   trigram (uint32: (b0 << 16) | (b1 << 8) | b2, ASCII folded to lowercase)
 *   [4..7]   relPostingOffset (uint32 relative to postingsOffset)
 *   [8..11]  byteLen (uint32)
 *   [12..15] docFreq (uint32)
 */
const MAGIC_TRGM = 0x4d475254; // "TRGM" little-endian
const HEADER_BYTES = 32;
const ENTRY_BYTES = 16;

// Reusable fixed-size linear-probing set for GC-free trigram extraction per file
const PROBE_SIZE = 16384; // power of 2
const PROBE_MASK = PROBE_SIZE - 1;
const probeKeys = new Uint32Array(PROBE_SIZE);
const probeEpoch = new Uint32Array(PROBE_SIZE);
let currentEpoch = 1;

function foldLowerByte(b: number): number {
  return b >= 65 && b <= 90 ? b + 32 : b;
}

/**
 * Extracts deduplicated 24-bit ASCII-lowercase-folded trigrams directly from a raw UTF-8 Buffer
 * without string allocation. Returns `Uint32Array` of unique trigrams (empty if binary/too short).
 */
export function extractUniqueLowerTrigramsFromBuffer(buf: Buffer): Uint32Array {
  const len = buf.length;
  if (len < 3) return new Uint32Array(0);

  // Quick NUL-byte check in first 1KB to skip binary files cleanly
  const sampleEnd = Math.min(len, 1024);
  for (let i = 0; i < sampleEnd; i += 1) {
    if (buf[i] === 0) return new Uint32Array(0);
  }

  currentEpoch += 1;
  if (currentEpoch >= 0xfffffff0) {
    probeEpoch.fill(0);
    currentEpoch = 1;
  }
  const ep = currentEpoch;
  const collected: number[] = [];

  let b0 = foldLowerByte(buf[0]!);
  let b1 = foldLowerByte(buf[1]!);

  for (let i = 2; i < len; i += 1) {
    const b2 = foldLowerByte(buf[i]!);
    if (b2 !== 10 && b2 !== 13 && b1 !== 10 && b1 !== 13 && b0 !== 10 && b0 !== 13) {
      const tri = (b0 << 16) | (b1 << 8) | b2;
      let slot = (Math.imul(tri, 0x9e3779b1) >>> 0) & PROBE_MASK;
      let probed = 0;
      let inserted = false;
      while (probed < PROBE_SIZE) {
        if (probeEpoch[slot] !== ep) {
          probeEpoch[slot] = ep;
          probeKeys[slot] = tri;
          collected.push(tri);
          inserted = true;
          break;
        }
        if (probeKeys[slot] === tri) {
          inserted = false;
          break;
        }
        slot = (slot + 1) & PROBE_MASK;
        probed += 1;
      }
      if (!inserted && probed >= PROBE_SIZE) {
        // Extremely high-entropy gigantic file safety fallback
        break;
      }
    }
    b0 = b1;
    b1 = b2;
  }

  return Uint32Array.from(collected);
}

/**
 * Extracts query trigrams from a plain lowercase string (`len >= 3`).
 */
export function extractLiteralTrigrams(text: string): number[] {
  const buf = Buffer.from(text, "utf8");
  if (buf.length < 3) return [];
  const out = new Set<number>();
  for (let i = 2; i < buf.length; i += 1) {
    const b0 = foldLowerByte(buf[i - 2]!);
    const b1 = foldLowerByte(buf[i - 1]!);
    const b2 = foldLowerByte(buf[i]!);
    if (b0 === 10 || b0 === 13 || b1 === 10 || b1 === 13 || b2 === 10 || b2 === 13) continue;
    out.add((b0 << 16) | (b1 << 8) | b2);
  }
  return [...out];
}

export interface TrigramQueryPlan {
  /** OR of clauses; a document matches if ANY clause's AND trigrams all hit. Null => unsafe for trigram filter, use live fallback. */
  orClauses: number[][];
}

/**
 * Conservative regex/literal -> trigram planner (`Zoekt`/`tgrep` style).
 * Returns `null` whenever any alternation branch lacks a guaranteed >= 3-byte literal
 * (guaranteeing zero false negatives).
 */
export function buildTrigramQueryPlan(pattern: string, literal: boolean): TrigramQueryPlan | null {
  if (!pattern) return null;
  if (literal) {
    const tris = extractLiteralTrigrams(pattern);
    return tris.length > 0 ? { orClauses: [tris] } : null;
  }

  // Split top-level alternations `a|b` safely outside parentheses/char-classes
  const branches = splitTopLevelAlternations(pattern);
  if (branches.length === 0 || branches.length > 12) return null;

  const orClauses: number[][] = [];
  for (const branch of branches) {
    const branchLits = extractMandatoryLiteralsFromRegexBranch(branch);
    const branchTris: number[] = [];
    for (const lit of branchLits) {
      for (const tri of extractLiteralTrigrams(lit)) {
        if (!branchTris.includes(tri)) branchTris.push(tri);
      }
    }
    if (branchTris.length === 0) {
      // One branch cannot be narrowed by trigrams -> whole query cannot safely exclude via trigrams
      return null;
    }
    orClauses.push(branchTris);
  }
  return orClauses.length > 0 ? { orClauses } : null;
}

function unwrapOuterParens(raw: string): string {
  let s = raw.trim();
  while (s.startsWith("(") && s.endsWith(")")) {
    let depth = 0;
    let inClass = false;
    let esc = false;
    let wrapsWhole = true;
    for (let i = 0; i < s.length; i += 1) {
      const ch = s[i]!;
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (inClass) { if (ch === "]") inClass = false; }
      else if (ch === "[") inClass = true;
      else if (ch === "(") depth += 1;
      else if (ch === ")") {
        depth -= 1;
        if (depth === 0 && i < s.length - 1) {
          wrapsWhole = false;
          break;
        }
      }
    }
    if (!wrapsWhole || depth !== 0) break;
    s = s.slice(1, -1).trim();
  }
  return s;
}

function splitTopLevelAlternations(rawPattern: string): string[] {
  const pattern = unwrapOuterParens(rawPattern);
  const parts: string[] = [];
  let depth = 0;
  let inClass = false;
  let escaped = false;
  let start = 0;

  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i]!;
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      escaped = true;
      continue;
    }
    if (inClass) {
      if (ch === "]") inClass = false;
      continue;
    }
    if (ch === "[") {
      inClass = true;
      continue;
    }
    if (ch === "(") {
      depth += 1;
      continue;
    }
    if (ch === ")") {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (ch === "|" && depth === 0) {
      parts.push(pattern.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(pattern.slice(start));
  return parts.map((p) => p.trim()).filter(Boolean);
}

/**
 * Extracts only top-level strictly-required contiguous literal substrings (`length >= 3`) from a regex branch.
 * Quantifiers like `*`, `?`, `{0,n}` discard the preceding token safely.
 */
function extractMandatoryLiteralsFromRegexBranch(branch: string): string[] {
  const tokens: Array<{ char: string; isLiteral: boolean }> = [];
  let i = 0;
  while (i < branch.length) {
    const ch = branch[i]!;
    if (ch === "\\") {
      const next = branch[i + 1];
      if (!next) break;
      const metaEscapes = new Set(["d", "D", "w", "W", "s", "S", "b", "B", "p", "P", "k", "x", "u", "n", "r", "t"]);
      if (metaEscapes.has(next)) {
        if (next === "n" || next === "t") {
          tokens.push({ char: next === "n" ? "\n" : "\t", isLiteral: false });
        } else {
          tokens.push({ char: "", isLiteral: false });
        }
      } else {
        tokens.push({ char: next, isLiteral: true });
      }
      i += 2;
    } else if (ch === "[" || ch === "(") {
      // Skip group/char class conservatively (and treat following quantifier as optionality)
      const close = ch === "[" ? "]" : ")";
      let j = i + 1;
      let esc = false;
      let nested = 1;
      while (j < branch.length && nested > 0) {
        const c = branch[j]!;
        if (esc) esc = false;
        else if (c === "\\") esc = true;
        else if (ch === "(" && c === "(") nested += 1;
        else if (c === close) nested -= 1;
        j += 1;
      }
      tokens.push({ char: "", isLiteral: false });
      i = j;
    } else if (ch === "^" || ch === "$" || ch === ".") {
      tokens.push({ char: "", isLiteral: false });
      i += 1;
    } else if (ch === "?" || ch === "*" || ch === "+" || ch === "{") {
      // Look at quantifier applied to previous token
      let qEnd = i + 1;
      if (ch === "{") {
        const closeBrace = branch.indexOf("}", i);
        if (closeBrace >= 0) qEnd = closeBrace + 1;
      }
      const optional = ch === "?" || ch === "*" || (ch === "{" && /^\{0\b/.test(branch.slice(i, qEnd)));
      if (optional && tokens.length > 0) {
        tokens[tokens.length - 1] = { char: "", isLiteral: false };
      }
      // Also break contiguous literal after a + or {m,n} repeat
      if (ch === "+" || ch === "{") {
        tokens.push({ char: "", isLiteral: false });
      }
      i = qEnd;
      if (branch[i] === "?") i += 1;
    } else {
      tokens.push({ char: ch, isLiteral: true });
      i += 1;
    }
  }

  const out: string[] = [];
  let run = "";
  for (const t of tokens) {
    if (t.isLiteral) {
      run += t.char;
    } else {
      if (run.length >= 3) out.push(run);
      run = "";
    }
  }
  if (run.length >= 3) out.push(run);
  return out;
}

export function encodeVarintDeltas(sortedDocIds: readonly number[]): Buffer {
  const bytes: number[] = [];
  let prev = 0;
  for (let i = 0; i < sortedDocIds.length; i += 1) {
    let delta = sortedDocIds[i]! - prev;
    prev = sortedDocIds[i]!;
    while (delta >= 0x80) {
      bytes.push((delta & 0x7f) | 0x80);
      delta >>>= 7;
    }
    bytes.push(delta);
  }
  return Buffer.from(bytes);
}

export function decodeVarintDeltas(buf: Buffer, expectedCount?: number): Uint32Array {
  const out = new Uint32Array(expectedCount ?? buf.length);
  let outIdx = 0;
  let prev = 0;
  let val = 0;
  let shift = 0;
  for (let i = 0; i < buf.length; i += 1) {
    const b = buf[i]!;
    val |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) {
      prev += val;
      out[outIdx++] = prev;
      val = 0;
      shift = 0;
    } else {
      shift += 7;
    }
  }
  return outIdx === out.length ? out : out.subarray(0, outIdx);
}

export function intersectSortedUint32(a: Uint32Array, b: Uint32Array): Uint32Array {
  const minLen = Math.min(a.length, b.length);
  const out = new Uint32Array(minLen);
  let i = 0;
  let j = 0;
  let k = 0;
  while (i < a.length && j < b.length) {
    const av = a[i]!;
    const bv = b[j]!;
    if (av === bv) {
      out[k++] = av;
      i += 1;
      j += 1;
    } else if (av < bv) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return out.subarray(0, k);
}

export interface ShardDocMeta {
  relPath: string;
  sizeBytes: number;
  mtimeMs: number;
}

export interface CachedShardDir {
  docCount: number;
  entryCount: number;
  postingsOffset: number;
  tableBuf: Buffer;
}

export interface ShardWriteResult {
  docCount: number;
  entryCount: number;
  shardBytes: number;
  shardSha256: string;
  metaSha256: string;
  bloomSha256: string;
  bloomBytes: number;
}

/**
 * Writes `.nidx` binary trigram shard, `.meta.json`, and negative-skip `.bloom` atomically with fsync + SHA-256 digests.
 */
export async function writeBinaryTrigramShard(
  shardPath: string,
  metaPath: string,
  docs: readonly ShardDocMeta[],
  postingsByTrigram: Map<number, number[]>,
  bloomPath?: string,
): Promise<ShardWriteResult> {
  const sortedTrigrams = [...postingsByTrigram.keys()].sort((a, b) => a - b);
  const entryCount = sortedTrigrams.length;
  const tableOffset = HEADER_BYTES;
  const postingsOffset = tableOffset + entryCount * ENTRY_BYTES;

  const encodedChunks: Buffer[] = [];
  const tableBuf = Buffer.allocUnsafe(entryCount * ENTRY_BYTES);
  const bloom = new BinaryBloomFilter(Math.max(64, entryCount), 10, 7);
  let relOffset = 0;

  for (let idx = 0; idx < entryCount; idx += 1) {
    const tri = sortedTrigrams[idx]!;
    bloom.addUint32(tri);
    const docIds = postingsByTrigram.get(tri)!;
    const encoded = encodeVarintDeltas(docIds);
    encodedChunks.push(encoded);

    const pos = idx * ENTRY_BYTES;
    tableBuf.writeUInt32LE(tri >>> 0, pos);
    tableBuf.writeUInt32LE(relOffset >>> 0, pos + 4);
    tableBuf.writeUInt32LE(encoded.length >>> 0, pos + 8);
    tableBuf.writeUInt32LE(docIds.length >>> 0, pos + 12);
    relOffset += encoded.length;
  }

  const headerBuf = Buffer.alloc(HEADER_BYTES);
  headerBuf.writeUInt32LE(MAGIC_TRGM, 0);
  headerBuf.writeUInt32LE(1, 4);
  headerBuf.writeUInt32LE(docs.length >>> 0, 8);
  headerBuf.writeUInt32LE(entryCount >>> 0, 12);
  headerBuf.writeUInt32LE(tableOffset >>> 0, 16);
  headerBuf.writeUInt32LE(postingsOffset >>> 0, 20);

  const metaWrite = await atomicWriteWithFsync(metaPath, JSON.stringify(docs));
  const shardWrite = await atomicWriteWithFsync(shardPath, Buffer.concat([headerBuf, tableBuf, ...encodedChunks]));
  let bloomSha256 = "";
  let bloomBytes = 0;
  if (bloomPath) {
    const bloomBuf = bloom.serialize();
    const bw = await atomicWriteWithFsync(bloomPath, bloomBuf);
    bloomSha256 = bw.sha256;
    bloomBytes = bw.bytes;
  }
  return {
    docCount: docs.length,
    entryCount,
    shardBytes: shardWrite.bytes,
    shardSha256: shardWrite.sha256,
    metaSha256: metaWrite.sha256,
    bloomSha256,
    bloomBytes,
  };
}

/**
 * Reads Header + compact sorted directory table of a shard, verifying optional expected SHA-256 cleanly.
 */
export async function loadShardDirectory(
  shardPath: string,
  expectedSha256?: string,
): Promise<(CachedShardDir & { rawBytes: number }) | null> {
  if (!existsSync(shardPath)) return null;
  if (expectedSha256) {
    const full = await readFile(shardPath).catch(() => null);
    if (!full || sha256Hex(full) !== expectedSha256) return null;
    if (full.length < HEADER_BYTES) return null;
    if (full.readUInt32LE(0) !== MAGIC_TRGM || full.readUInt32LE(4) !== 1) return null;
    const docCount = full.readUInt32LE(8);
    const entryCount = full.readUInt32LE(12);
    const tableOffset = full.readUInt32LE(16);
    const postingsOffset = full.readUInt32LE(20);
    const tableBytes = entryCount * ENTRY_BYTES;
    if (tableOffset + tableBytes > full.length || postingsOffset > full.length) return null;
    const tableBuf = Buffer.from(full.subarray(tableOffset, tableOffset + tableBytes));
    return { docCount, entryCount, postingsOffset, tableBuf, rawBytes: tableBytes + HEADER_BYTES };
  }

  const fh = await open(shardPath, "r");
  try {
    const st = await fh.stat();
    const header = Buffer.allocUnsafe(HEADER_BYTES);
    const { bytesRead } = await fh.read(header, 0, HEADER_BYTES, 0);
    if (bytesRead < HEADER_BYTES) return null;
    if (header.readUInt32LE(0) !== MAGIC_TRGM || header.readUInt32LE(4) !== 1) return null;

    const docCount = header.readUInt32LE(8);
    const entryCount = header.readUInt32LE(12);
    const tableOffset = header.readUInt32LE(16);
    const postingsOffset = header.readUInt32LE(20);
    const tableBytes = entryCount * ENTRY_BYTES;
    if (tableOffset + tableBytes > st.size || postingsOffset > st.size) return null;
    const tableBuf = Buffer.allocUnsafe(tableBytes);
    if (tableBytes > 0) {
      const tableRead = await fh.read(tableBuf, 0, tableBytes, tableOffset);
      if (tableRead.bytesRead < tableBytes) return null;
    }
    return { docCount, entryCount, postingsOffset, tableBuf, rawBytes: tableBytes + HEADER_BYTES };
  } finally {
    await fh.close();
  }
}

export async function loadShardBloom(
  bloomPath: string,
  expectedSha256?: string,
): Promise<BinaryBloomFilter | null> {
  if (!existsSync(bloomPath)) return null;
  try {
    const raw = await readFile(bloomPath);
    if (expectedSha256 && sha256Hex(raw) !== expectedSha256) return null;
    return BinaryBloomFilter.deserialize(raw);
  } catch {
    return null;
  }
}

function binarySearchShardDir(
  dir: CachedShardDir,
  trigram: number,
): { relOffset: number; byteLen: number; docFreq: number } | null {
  let lo = 0;
  let hi = dir.entryCount - 1;
  const target = trigram >>> 0;
  const buf = dir.tableBuf;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const pos = mid * ENTRY_BYTES;
    const midTri = buf.readUInt32LE(pos);
    if (midTri === target) {
      return {
        relOffset: buf.readUInt32LE(pos + 4),
        byteLen: buf.readUInt32LE(pos + 8),
        docFreq: buf.readUInt32LE(pos + 12),
      };
    }
    if (midTri < target) lo = mid + 1;
    else hi = mid - 1;
  }
  return null;
}

/**
 * Evaluates a trigram query plan against a binary shard using rarest-first posting reads.
 * Only reads the byte ranges of matching posting lists from disk — zero full-shard loads.
 */
export async function queryBinaryTrigramShard(
  shardPath: string,
  dir: CachedShardDir,
  plan: TrigramQueryPlan,
): Promise<number[]> {
  if (dir.docCount === 0 || dir.entryCount === 0) return [];
  const candidateDocIds = new Set<number>();
  const fh = await open(shardPath, "r");
  try {
    for (const clause of plan.orClauses) {
      const lookups: Array<{ relOffset: number; byteLen: number; docFreq: number }> = [];
      let impossibleClause = false;
      for (const tri of clause) {
        const entry = binarySearchShardDir(dir, tri);
        if (!entry) {
          impossibleClause = true;
          break;
        }
        lookups.push(entry);
      }
      if (impossibleClause || lookups.length === 0) continue;

      // Zoekt/tgrep optimization: intersect smallest postings first!
      lookups.sort((a, b) => a.docFreq - b.docFreq);

      let intersection: Uint32Array | null = null;
      for (const info of lookups.slice(0, 6)) {
        const postBuf = Buffer.allocUnsafe(info.byteLen);
        await fh.read(postBuf, 0, info.byteLen, dir.postingsOffset + info.relOffset);
        const decoded = decodeVarintDeltas(postBuf, info.docFreq);
        if (intersection === null) {
          intersection = decoded;
        } else {
          intersection = intersectSortedUint32(intersection, decoded);
        }
        if (intersection.length === 0) break;
      }

      if (intersection && intersection.length > 0) {
        for (let i = 0; i < intersection.length; i += 1) {
          candidateDocIds.add(intersection[i]!);
        }
      }
    }
  } finally {
    await fh.close();
  }
  return [...candidateDocIds];
}

export async function loadShardDocsMeta(
  metaPath: string,
  expectedSha256?: string
): Promise<ShardDocMeta[] | null> {
  if (!existsSync(metaPath)) return null;
  try {
    const buf = await readFile(metaPath);
    if (expectedSha256 && sha256Hex(buf) !== expectedSha256) {
      return null;
    }
    const parsed = JSON.parse(buf.toString("utf8"));
    return Array.isArray(parsed) ? (parsed as ShardDocMeta[]) : null;
  } catch {
    return null;
  }
}

export function shardFilesForId(
  indexDir: string,
  shardId: number
): { shardPath: string; metaPath: string; bloomPath: string } {
  return {
    shardPath: join(indexDir, `shard_${shardId}.nidx`),
    metaPath: join(indexDir, `shard_${shardId}.meta.json`),
    bloomPath: join(indexDir, `shard_${shardId}.bloom`),
  };
}

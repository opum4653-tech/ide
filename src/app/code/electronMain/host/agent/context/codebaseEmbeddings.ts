/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from "node:crypto";
import type { EmbeddingCompatibilityProfile } from "@app/storage";

export const EMBEDDING_DIMS = 384;
export const EMBEDDING_MODEL_REVISION = "1";
export const PREPROCESSING_FINGERPRINT = "ws-norm-v1";
export const CHUNKING_VERSION = 1;
const DEFAULT_EMBEDDING_MODEL = "local-fnv1a";
const EMBEDDING_CACHE_VERSION = 1;
const EMBEDDING_CACHE_MAX_ENTRIES = 2000;

const embeddingCache = new Map<string, number[]>();
let embeddingCacheHits = 0;
let embeddingCacheMisses = 0;
let embeddingComputeCalls = 0;

function isEmbeddingCacheDisabled(): boolean {
  return process.env.NINSOR_EMBEDDING_CACHE_DISABLED === "1";
}

export function resolveEmbeddingModelId(modelId?: string): string {
  const custom = modelId?.trim() || process.env.NINSOR_EMBEDDING_MODEL?.trim();
  return custom || DEFAULT_EMBEDDING_MODEL;
}

export function getActiveEmbeddingProfile(modelId?: string): EmbeddingCompatibilityProfile {
  return {
    modelId: resolveEmbeddingModelId(modelId),
    modelRevision: process.env.NINSOR_EMBEDDING_REVISION?.trim() || EMBEDDING_MODEL_REVISION,
    dims: EMBEDDING_DIMS,
    preprocessingFingerprint: PREPROCESSING_FINGERPRINT,
    chunkingVersion: CHUNKING_VERSION,
  };
}

function normalizeEmbeddingInput(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}

function embeddingCacheKey(text: string, modelId?: string): string {
  const normalized = normalizeEmbeddingInput(text);
  const digest = createHash("sha256").update(normalized).digest("hex");
  return `${resolveEmbeddingModelId(modelId)}:v${EMBEDDING_CACHE_VERSION}:${EMBEDDING_DIMS}:${digest}`;
}

function evictEmbeddingCacheIfNeeded(): void {
  while (embeddingCache.size > EMBEDDING_CACHE_MAX_ENTRIES) {
    const oldestKey = embeddingCache.keys().next().value;
    if (oldestKey === undefined) break;
    embeddingCache.delete(oldestKey);
  }
}

export function clearEmbeddingCache(): void {
  embeddingCache.clear();
  embeddingCacheHits = 0;
  embeddingCacheMisses = 0;
  embeddingComputeCalls = 0;
}

export function getEmbeddingCacheStats(): {
  size: number;
  max: number;
  version: number;
  model: string;
  dims: number;
  disabled: boolean;
  hits: number;
  misses: number;
  calls: number;
  hitRate: number;
} {
  const total = embeddingCacheHits + embeddingCacheMisses;
  return {
    size: embeddingCache.size,
    max: EMBEDDING_CACHE_MAX_ENTRIES,
    version: EMBEDDING_CACHE_VERSION,
    model: resolveEmbeddingModelId(),
    dims: EMBEDDING_DIMS,
    disabled: isEmbeddingCacheDisabled(),
    hits: embeddingCacheHits,
    misses: embeddingCacheMisses,
    calls: embeddingComputeCalls,
    hitRate: total > 0 ? embeddingCacheHits / total : 0,
  };
}

function fnv1aHash(token: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < token.length; i += 1) {
    h ^= token.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

export function tokenizeSemanticIdentifiers(text: string): string[] {
  const expanded = text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_./\\:-]+/g, " ")
    .toLowerCase();
  return expanded
    .split(/[^a-z0-9]+/u)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

/**
 * Deterministic L2-normalized 384-dim dense embedding via signed identifier + bigram/trigram hashing.
 * Runs synchronously in pure JS with zero native binary or network failures; optionally overridable.
 *
 * Results are cached in the canonical {@link embeddingCache} (keyed by a SHA-256 hash of the
 * normalized text, never the raw text itself). The cache is bounded and LRU-evicted; disable it
 * with `NINSOR_EMBEDDING_CACHE_DISABLED=1` or {@link clearEmbeddingCache}.
 */
export function computeTextEmbedding(text: string, opts?: { modelId?: string }): number[] {
  const cacheDisabled = isEmbeddingCacheDisabled();
  const cacheKey = cacheDisabled ? "" : embeddingCacheKey(text, opts?.modelId);
  if (!cacheDisabled) {
    const cached = embeddingCache.get(cacheKey);
    if (cached) {
      embeddingCacheHits += 1;
      embeddingCache.delete(cacheKey);
      embeddingCache.set(cacheKey, cached);
      return cached;
    }
    embeddingCacheMisses += 1;
  }

  embeddingComputeCalls += 1;
  const vec = new Float64Array(EMBEDDING_DIMS);
  const tokens = tokenizeSemanticIdentifiers(text).slice(0, 600);
  if (tokens.length === 0) {
    const empty = Array.from(vec);
    if (!cacheDisabled) {
      embeddingCache.set(cacheKey, empty);
      evictEmbeddingCacheIfNeeded();
    }
    return empty;
  }

  const addFeature = (feature: string, weight: number) => {
    const idx = fnv1aHash(feature) % EMBEDDING_DIMS;
    const sign = (fnv1aHash(feature, 0x9e3779b1) & 1) === 0 ? 1 : -1;
    vec[idx] += sign * weight;
  };

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i]!;
    addFeature(`id:${tok}`, 2.0);
    if (i + 1 < tokens.length) {
      addFeature(`bg:${tok}_${tokens[i + 1]}`, 1.4);
    }
    if (tok.length >= 4 && i < 160) {
      for (let k = 0; k <= tok.length - 3 && k < 10; k += 1) {
        addFeature(`cg:${tok.slice(k, k + 3)}`, 0.45);
      }
    }
  }

  let normSq = 0;
  for (let i = 0; i < EMBEDDING_DIMS; i += 1) {
    normSq += vec[i]! * vec[i]!;
  }
  const invNorm = normSq > 0 ? 1 / Math.sqrt(normSq) : 0;
  const out = new Array<number>(EMBEDDING_DIMS);
  for (let i = 0; i < EMBEDDING_DIMS; i += 1) {
    out[i] = Number((vec[i]! * invNorm).toFixed(5));
  }

  if (!cacheDisabled) {
    embeddingCache.set(cacheKey, out);
    evictEmbeddingCacheIfNeeded();
  }
  return out;
}

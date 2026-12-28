/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

interface CacheEntry<T> {
  result: T;
  expires: number;
  inFlight?: Promise<T>;
}

const sessionsCache = new Map<string, CacheEntry<unknown>>();

const LIST_SESSIONS_TTL_MS = 5_000;
const LIST_ALL_PI_SESSIONS_TTL_MS = 30_000;

const LIST_SESSIONS_KEY_PREFIX = "listSessions:";
const LIST_ALL_PI_SESSIONS_KEY = "listAllNinsorSessions";

let epoch = 0;

export function currentCacheEpoch(): number {
  return epoch;
}

export function bumpCacheEpoch(): void {
  epoch += 1;
  sessionsCache.clear();
}

export function withCache<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const scopedKey = `${epoch}:${key}`;
  const now = Date.now();
  const hit = sessionsCache.get(scopedKey) as CacheEntry<T> | undefined;
  if (hit && hit.expires > now) {
    return Promise.resolve(hit.result);
  }
  if (hit?.inFlight) {
    return hit.inFlight;
  }
  const p = fn()
    .then((result) => {
      sessionsCache.set(scopedKey, { result: result as unknown, expires: Date.now() + ttlMs });
      return result;
    })
    .finally(() => {
      const entry = sessionsCache.get(scopedKey) as CacheEntry<T> | undefined;
      if (entry) delete entry.inFlight;
    });
  sessionsCache.set(scopedKey, { ...(hit ?? {}), inFlight: p } as CacheEntry<T>);
  return p;
}

export function cachedListSessions<T>(cwd: string, fn: () => Promise<T>): Promise<T> {
  return withCache(`${LIST_SESSIONS_KEY_PREFIX}${cwd}`, LIST_SESSIONS_TTL_MS, fn);
}

export function cachedListAllNinsorSessions<T>(fn: () => Promise<T>): Promise<T> {
  return withCache(LIST_ALL_PI_SESSIONS_KEY, LIST_ALL_PI_SESSIONS_TTL_MS, fn);
}

export function invalidateSessionsCache(): void {
  bumpCacheEpoch();
}

export function __resetSessionsCacheForTest(): void {
  sessionsCache.clear();
}

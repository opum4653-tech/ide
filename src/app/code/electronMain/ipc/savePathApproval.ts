/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { LRUCache } from "lru-cache";

const MAX_APPROVED = 512;
const approvedSavePaths = new LRUCache<string, true>({ max: MAX_APPROVED });
const approvedOpenPaths = new LRUCache<string, true>({ max: MAX_APPROVED });

function canonicalKey(candidate: string): string {
  const resolved = resolve(candidate);
  let real = resolved;
  try {
    real = realpathSync(resolved);
  } catch {
    // target may not exist yet for Save dialog paths
  }
  return process.platform === "win32" ? real.toLowerCase() : real;
}

export function approveOpenPaths(candidates: readonly string[] | null | undefined): void {
  if (!candidates) return;
  for (const candidate of candidates) {
    if (!candidate) continue;
    approvedOpenPaths.set(canonicalKey(candidate), true);
  }
}

export function isApprovedOpenPath(candidate: string): boolean {
  if (!candidate) return false;
  return approvedOpenPaths.has(canonicalKey(candidate));
}

export function approveSavePath(candidate: string | null): string | null {
  if (!candidate) return null;
  approvedSavePaths.set(canonicalKey(candidate), true);
  return candidate;
}

export function requireApprovedSavePath(candidate: string): string {
  const key = canonicalKey(candidate);
  if (!approvedSavePaths.has(key)) throw new Error("Export path must come from the Save dialog");
  approvedSavePaths.delete(key);
  return resolve(candidate);
}

export function approvedSavePathCount(): number {
  return approvedSavePaths.size;
}

export function resetApprovedSavePaths(): void {
  approvedSavePaths.clear();
}

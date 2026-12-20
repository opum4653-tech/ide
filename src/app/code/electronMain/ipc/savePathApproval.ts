/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { resolve } from "node:path";
import { LRUCache } from "lru-cache";

const MAX_APPROVED = 512;
const approvedSavePaths = new LRUCache<string, true>({ max: MAX_APPROVED });
const approvedOpenPaths = new LRUCache<string, true>({ max: MAX_APPROVED });

export function approveOpenPaths(candidates: readonly string[] | null | undefined): void {
  if (!candidates) return;
  for (const candidate of candidates) {
    if (!candidate) continue;
    approvedOpenPaths.set(resolve(candidate), true);
  }
}

export function isApprovedOpenPath(candidate: string): boolean {
  if (!candidate) return false;
  return approvedOpenPaths.has(resolve(candidate));
}

export function approveSavePath(candidate: string | null): string | null {
  if (!candidate) return null;
  approvedSavePaths.set(resolve(candidate), true);
  return candidate;
}

export function requireApprovedSavePath(candidate: string): string {
  const resolved = resolve(candidate);
  if (!approvedSavePaths.has(resolved)) throw new Error("Export path must come from the Save dialog");
  approvedSavePaths.delete(resolved);
  return resolved;
}

export function approvedSavePathCount(): number {
  return approvedSavePaths.size;
}

export function resetApprovedSavePaths(): void {
  approvedSavePaths.clear();
}

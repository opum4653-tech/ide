/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { resolve } from "node:path";

const MAX_APPROVED = 64;
const approvedSavePaths = new Set<string>();
const approvedOpenPaths = new Set<string>();

export function approveOpenPaths(candidates: readonly string[] | null | undefined): void {
  if (!candidates) return;
  for (const candidate of candidates) {
    if (!candidate) continue;
    const resolved = resolve(candidate);
    approvedOpenPaths.add(resolved);
    while (approvedOpenPaths.size > MAX_APPROVED) {
      approvedOpenPaths.delete(approvedOpenPaths.values().next().value as string);
    }
  }
}

export function isApprovedOpenPath(candidate: string): boolean {
  if (!candidate) return false;
  return approvedOpenPaths.has(resolve(candidate));
}

export function approveSavePath(candidate: string | null): string | null {
  if (!candidate) return null;
  const resolved = resolve(candidate);
  approvedSavePaths.add(resolved);
  while (approvedSavePaths.size > MAX_APPROVED) {
    approvedSavePaths.delete(approvedSavePaths.values().next().value as string);
  }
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

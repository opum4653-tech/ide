/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { resolve } from "node:path";
import { withFileMutationQueue } from "@earendil-works/pi-coding-agent";

function normalizeLockKey(filePath: string): string {
  const abs = resolve(filePath);
  return process.platform === "win32" ? abs.toLowerCase() : abs;
}

/**
 * Serializes async mutations targeting the same file path via `@earendil-works/pi-coding-agent`'s
 * `withFileMutationQueue`, while allowing mutations on distinct files to execute concurrently.
 */
export async function withFileWriteLock<T>(
  filePath: string,
  fn: () => Promise<T>,
): Promise<T> {
  return withFileMutationQueue(normalizeLockKey(filePath), fn);
}

/**
 * Acquires per-file locks in sorted canonical order to prevent AB-BA deadlocks
 * when multiple multi-file operations run concurrently.
 */
export async function withMultiFileWriteLocks<T>(
  filePaths: readonly string[],
  fn: () => Promise<T>,
): Promise<T> {
  const keys = [...new Set(filePaths.map((p) => normalizeLockKey(p)))].sort();
  if (keys.length === 0) return fn();

  const acquireAt = (idx: number): Promise<T> => {
    if (idx >= keys.length) return fn();
    return withFileWriteLock(keys[idx]!, () => acquireAt(idx + 1));
  };
  return acquireAt(0);
}

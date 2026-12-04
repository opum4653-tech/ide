/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { resolve } from "node:path";

const tailByPath = new Map<string, Promise<void>>();

function normalizeLockKey(filePath: string): string {
  const abs = resolve(filePath);
  return process.platform === "win32" ? abs.toLowerCase() : abs;
}

/**
 * Serializes async mutations targeting the same file path while allowing
 * mutations on distinct files to execute concurrently.
 */
export async function withFileWriteLock<T>(
  filePath: string,
  fn: () => Promise<T>,
): Promise<T> {
  const key = normalizeLockKey(filePath);
  const prev = tailByPath.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((res) => {
    release = res;
  });
  const chained = prev.then(() => current, () => current);
  tailByPath.set(key, chained);

  await prev.catch(() => undefined);
  try {
    return await fn();
  } finally {
    release();
    if (tailByPath.get(key) === chained) {
      tailByPath.delete(key);
    }
  }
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

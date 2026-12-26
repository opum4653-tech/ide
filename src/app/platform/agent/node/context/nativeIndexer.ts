/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export interface NativeWalkOptions {
  maxFileBytes?: number;
  computeHash?: boolean;
  includeHidden?: boolean;
  maxFiles?: number;
}

export interface NativeWalkedFileEntry {
  relPath: string;
  sizeBytes: number;
  mtimeMs: number;
  sha256?: string;
}

export interface NativeSymbolSummary {
  name: string;
  kind: string;
  line: number;
  endLine: number;
  signature?: string;
}

export interface NativeEdgeSummary {
  edgeKind: string;
  fromSymbol: string;
  toTarget: string;
  line: number;
}

export interface NativeParsedCodeResult {
  language: string;
  astParsed: boolean;
  symbols: NativeSymbolSummary[];
  edges: NativeEdgeSummary[];
}

export interface NativeScrubSecretsResult {
  text: string;
  redactedCount: number;
}

export interface NativeGitStatusSummary {
  branch: string;
  dirty: boolean;
  stagedCount: number;
  modifiedCount: number;
  untrackedCount: number;
  totalChanged: number;
}

export interface NativeIndexerAddon {
  nativeIndexerVersion(): string;
  walkFiles(root: string, options?: NativeWalkOptions | null): Promise<NativeWalkedFileEntry[]>;
  parseFileSymbols(relPath: string, content: string): NativeParsedCodeResult;
  countTokens(text: string, encoding?: string | null): number;
  scrubSecrets(input: string, extraPatterns?: string[] | null): NativeScrubSecretsResult;
  gitStatusSummary(repoPath: string): Promise<NativeGitStatusSummary>;
}

let cachedAddon: NativeIndexerAddon | null | undefined;

function candidateNativeEntries(): string[] {
  const candidates: string[] = [];
  const baseDirs: string[] = [];
  const resourcesPath = (process as { resourcesPath?: string }).resourcesPath;
  if (resourcesPath) {
    baseDirs.push(join(resourcesPath, "native"));
  }
  baseDirs.push(join(process.cwd(), "native"));
  try {
    const here = dirname(fileURLToPath(import.meta.url));
    baseDirs.push(resolve(here, "../../../../../../native"));
  } catch {
    // CJS fallback covered by cwd and resourcesPath candidates.
  }
  const filenames =
    process.platform === "win32"
      ? ["indexer.js", "indexer.win32-x64-gnu.node", "index.win32-x64-gnu.node"]
      : ["indexer.js"];
  for (const dir of baseDirs) {
    for (const file of filenames) {
      candidates.push(join(dir, file));
    }
  }
  return candidates;
}

/**
 * Loads the optional Rust N-API native addon (`@app/native`) from `resources/native` or
 * workspace `native/indexer.js`. Returns `null` cleanly when not compiled on this machine so
 * callers fall back transparently to TypeScript implementations.
 */
export function getNativeIndexer(): NativeIndexerAddon | null {
  if (cachedAddon !== undefined) {
    return cachedAddon;
  }
  const req = createRequire(import.meta.url);
  for (const candidate of candidateNativeEntries()) {
    if (!existsSync(candidate)) continue;
    try {
      const loaded = req(candidate) as Partial<NativeIndexerAddon> | undefined;
      if (loaded && typeof loaded.countTokens === "function" && typeof loaded.parseFileSymbols === "function") {
        cachedAddon = loaded as NativeIndexerAddon;
        return cachedAddon;
      }
    } catch {
      // Continue trying fallback candidates (e.g., win32-x64-gnu local build if -msvc missing).
    }
  }
  cachedAddon = null;
  return null;
}

export function resetNativeIndexerCacheForTesting(): void {
  cachedAddon = undefined;
}

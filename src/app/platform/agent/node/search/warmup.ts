/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { LRUCache } from "lru-cache";
import { getCodebaseIndexer } from "../context/codebaseIndexer";
import { getUnifiedSearchEngine } from "./searchEngine";

const warmedRoots = new LRUCache<string, true>({ max: 32 });

/**
 * Triggers non-blocking path/trigram/AST index warmup when a workspace session binds or switches
 * so Turn-1 codebaseSearch, grep, find, and workspace_repomap hit warm indexes immediately.
 */
export function warmWorkspaceIndexes(rawCwd: string): void {
  const cwd = rawCwd?.trim();
  if (!cwd) return;
  const resolved = resolve(cwd);
  if (warmedRoots.has(resolved) || !existsSync(resolved)) return;
  warmedRoots.set(resolved, true);
  void getUnifiedSearchEngine().startBackgroundIndexing(resolved).catch(() => undefined);
  void getCodebaseIndexer().indexWorkspaceRoot(resolved, { watch: true }).catch(() => undefined);
}

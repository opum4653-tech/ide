/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from "node:fs";
import { dirname, resolve as resolvePath } from "node:path";

import type { AgentHostState } from "../mainAgent/core/stateShape";

const DSH_CORE_EXTENSIONS = [
  "goals",
  "messageFeedback",
] as const;

const BUILTIN_FEATURE_EXTENSIONS = [
  "debugloop/debugloop.ts",
  "worktreerace/worktreerace.ts",
  "diffreview/diffreview.ts",
] as const;

const PACKAGE_SOURCE_ROOT = "@app/dsh-core";

function findRepoRootWithDshCore(): string | undefined {
  const candidates = [import.meta.dirname, process.cwd()];
  for (const start of candidates) {
    let current = resolvePath(start);
    for (let depth = 0; depth < 10; depth++) {
      if (existsSync(resolvePath(current, "packages/runtime/dshCore/src"))) {
        return current;
      }
      const parent = dirname(current);
      if (parent === current) break;
      current = parent;
    }
  }
  return undefined;
}

function defaultResolveDshCoreExtensionPath(name: string): string | undefined {
  const repoRoot = findRepoRootWithDshCore();
  if (!repoRoot) return undefined;
  const tsSourcePath = resolvePath(repoRoot, "packages/runtime/dshCore/src", `${name}.ts`);
  if (existsSync(tsSourcePath)) return tsSourcePath;
  return undefined;
}

function defaultResolveFeatureExtensionPath(relPath: string): string | undefined {
  const repoRoot = findRepoRootWithDshCore();
  if (!repoRoot) return undefined;
  const tsSourcePath = resolvePath(repoRoot, "packages/extensions", relPath);
  if (existsSync(tsSourcePath)) return tsSourcePath;
  return undefined;
}

export function resolveDshCoreExtensionPaths(state: Pick<AgentHostState, "dshCoreExtensionPathsOverride">): readonly string[] {
  if (state.dshCoreExtensionPathsOverride && state.dshCoreExtensionPathsOverride.length > 0) {
    return [...state.dshCoreExtensionPathsOverride];
  }
  const resolved: string[] = [];
  for (const name of DSH_CORE_EXTENSIONS) {
    const path = defaultResolveDshCoreExtensionPath(name);
    if (path) resolved.push(path);
  }
  for (const relPath of BUILTIN_FEATURE_EXTENSIONS) {
    const path = defaultResolveFeatureExtensionPath(relPath);
    if (path) resolved.push(path);
  }
  return resolved;
}

export const __DSH_CORE_EXTENSIONS = DSH_CORE_EXTENSIONS;
export const __PACKAGE_SOURCE_ROOT = PACKAGE_SOURCE_ROOT;

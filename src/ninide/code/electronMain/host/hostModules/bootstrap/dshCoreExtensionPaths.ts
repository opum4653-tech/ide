/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from "node:fs";
import { resolve as resolvePath } from "node:path";

import type { AgentHostState } from "../stateShape";

const DSH_CORE_EXTENSIONS = [

  "goals",
  "message-feedback",
] as const;

const PACKAGE_SOURCE_ROOT = "@ninide/dsh-core";

function defaultResolveDshCoreExtensionPath(name: string): string | undefined {

  const repoRoot = resolvePath(import.meta.dirname, "..", "..", "..", "..", "..");
  const tsSourcePath = resolvePath(repoRoot, "packages/runtime/dshCore/src", `${name}.ts`);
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
  return resolved;
}

export const __DSH_CORE_EXTENSIONS = DSH_CORE_EXTENSIONS;
export const __PACKAGE_SOURCE_ROOT = PACKAGE_SOURCE_ROOT;

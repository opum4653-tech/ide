/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import ignore, { type Ignore } from "ignore";

export function resolveToolPath(baseCwd: string, targetPath?: unknown): string {
  const raw = typeof targetPath === "string" ? targetPath.trim() : "";
  if (!raw) return resolve(baseCwd);
  return isAbsolute(raw) ? resolve(raw) : resolve(baseCwd, raw);
}

export function isWithinRoot(root: string, candidate: string): boolean {
  const normRoot = resolve(root);
  const normCandidate = resolve(candidate);
  const rel = relative(normRoot, normCandidate);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

export function loadWorkspaceIgnore(baseCwd: string): Ignore {
  const ig = ignore();
  ig.add([".git", "node_modules", ".ninideTrash"]);
  for (const name of [".gitignore", ".ninideignore"]) {
    const file = join(baseCwd, name);
    if (!existsSync(file)) continue;
    try {
      ig.add(readFileSync(file, "utf8"));
    } catch {
      // Ignore unreadable ignore files
    }
  }
  return ig;
}

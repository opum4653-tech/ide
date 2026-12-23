/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { SdkWorkspaceError } from "./errors";

export class SdkWorkspace {
  readonly root: string;

  constructor(rootDir: string) {
    this.root = resolve(rootDir);
  }

  resolvePath(target: string): string {
    const abs = isAbsolute(target) ? resolve(target) : resolve(this.root, target);
    const rel = relative(this.root, abs);
    if (rel.startsWith("..") || isAbsolute(rel)) {
      throw new SdkWorkspaceError(`Path escapes workspace root (${this.root}): ${target}`, target);
    }
    return abs;
  }

  exists(target: string): boolean {
    return existsSync(this.resolvePath(target));
  }

  readText(target: string): string {
    return readFileSync(this.resolvePath(target), "utf8");
  }

  writeText(target: string, content: string): string {
    const abs = this.resolvePath(target);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content, "utf8");
    return abs;
  }
}

export function createWorkspace(rootDir: string): SdkWorkspace {
  return new SdkWorkspace(rootDir);
}

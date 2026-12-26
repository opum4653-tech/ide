/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { agentHome } from "@app/storage";

function findProjectRoot(startDir: string): string {
  let cur = startDir;
  for (let i = 0; i < 8; i += 1) {
    if (existsSync(join(cur, "package.json"))) return cur;
    const parent = dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return resolve(startDir, "..", "..", "..", "..");
}
const projectRoot = findProjectRoot(dirname(fileURLToPath(import.meta.url)));

const requireFromRoot = createRequire(resolve(projectRoot, "package.json"));

function readPackageJsonOnDisk(packageJsonPath: string): { version?: string } | null {
  if (!existsSync(packageJsonPath)) return null;
  try {
    return JSON.parse(readFileSync(packageJsonPath, "utf8")) as { version?: string };
  } catch {
    return null;
  }
}

function readMarketplacePackageJson(packageName: string): { version?: string } | null {
  const candidate = join(agentHome(), "plugins", packageName, "package.json");
  return readPackageJsonOnDisk(candidate);
}

function readProjectPackageJson(packageName: string): { version?: string } | null {
  const candidate = resolve(projectRoot, "node_modules", packageName, "package.json");
  return readPackageJsonOnDisk(candidate);
}

export function isNinsorPackageInstalled(packageName: string): boolean {
  if (!packageName) return false;
   
  try {
    requireFromRoot.resolve(packageName);
    return true;
  } catch {
     
  }
   
  if (readProjectPackageJson(packageName) !== null) return true;
   
  if (readMarketplacePackageJson(packageName) !== null) return true;
  return false;
}

export interface NinsorAgentPackageProbeResult {
  installed: boolean;
  version: string | null;
}

export function probeNinsorPackage(packageName: string): NinsorAgentPackageProbeResult {
  if (!packageName) return { installed: false, version: null };
   
  try {
    requireFromRoot.resolve(packageName);
    const pkg = readProjectPackageJson(packageName);
    return {
      installed: true,
      version: pkg && typeof pkg.version === "string" ? pkg.version : null,
    };
  } catch {
     
  }
   
  {
    const pkg = readProjectPackageJson(packageName);
    if (pkg) {
      return {
        installed: true,
        version: typeof pkg.version === "string" ? pkg.version : null,
      };
    }
  }
   
  {
    const pkg = readMarketplacePackageJson(packageName);
    if (pkg) {
      return {
        installed: true,
        version: typeof pkg.version === "string" ? pkg.version : null,
      };
    }
  }
  return { installed: false, version: null };
}

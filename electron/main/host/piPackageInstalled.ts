/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { agentHome } from "@ninide/storage";

const projectRoot = resolve(dirname(new URL(import.meta.url).pathname), "..", "..", "..");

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

export function isPiPackageInstalled(packageName: string): boolean {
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

export interface PiPackageProbeResult {
  installed: boolean;
  version: string | null;
}

export function probePiPackage(packageName: string): PiPackageProbeResult {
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

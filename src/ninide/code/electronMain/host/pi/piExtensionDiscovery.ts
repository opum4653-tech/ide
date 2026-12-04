/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { agentPath } from "@ninide/storage";

export const CANONICAL_PI_PACKAGES: readonly string[] = [
   
  "pi-hermes-memory",
  "@remnic/plugin-pi",
  "@juicesharp/rpiv-todo",
  "@anthropic/pi-todo",
   
  "pi-web-access",
  "@diegopetrucci/pi-web-access",
  "pi-mcp-adapter",
   
  "pi-plan-mode",
  "@narumitw/pi-plan-mode",
  "@arvoretech/pi-plan-mode",
  "@plannotator/pi-extension",
  "pi-permission-system",
   
  "pi-folder-trust",
  "@anthropic/pi-folder-trust",
  "pi-notification",
  "@anthropic/pi-notification",
   
  "pi-goal",
  "pi-goal-x",
  "@narumitw/pi-goal",
  "pi-automation",
  "pi-workflow",
  "pi-cron",
  "pi-schedule",
  "@anthropic/pi-automation",
  "pi-subagents",
   
  "pi-lens",
  "pi-simplify",
  "pi-hashline",
  "pi-worktree",
];

const ENTRY_CANDIDATES: readonly string[] = [
  "extension.js",
  "index.js",
  "dist/extension.js",
  "src/extension.js",
];

function nodeModulesRoots(): string[] {
  const roots = new Set<string>();

  try {
    roots.add(resolve(process.cwd(), "node_modules"));
  } catch {
     
  }

  try {
    const electronRoot = dirname(resolve(process.argv[1] ?? "."));
    roots.add(join(electronRoot, "node_modules"));
  } catch {
     
  }

  roots.add(agentPath("node_modules"));
  return Array.from(roots);
}

function probePackageDir(packageDir: string): string | undefined {
  if (!existsSync(packageDir)) return undefined;
  try {
    if (!statSync(packageDir).isDirectory()) return undefined;
  } catch {
    return undefined;
  }
  for (const entry of ENTRY_CANDIDATES) {
    const candidate = join(packageDir, entry);
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

function packageDirFromRoot(root: string, packageName: string): string {
  if (packageName.startsWith("@")) {
    const [scope, name] = packageName.split("/");
    return join(root, scope!, name!);
  }
  return join(root, packageName);
}

export interface DiscoveredPiPackage {
  packageName: string;
  entryPath: string;
  root: string;
}

export function discoverInstalledPiPackages(): readonly DiscoveredPiPackage[] {
  const results: DiscoveredPiPackage[] = [];
  const seen = new Set<string>();
  for (const root of nodeModulesRoots()) {
    if (!existsSync(root)) continue;
    for (const pkg of CANONICAL_PI_PACKAGES) {
      if (seen.has(pkg)) continue;
      const dir = packageDirFromRoot(root, pkg);
      const entry = probePackageDir(dir);
      if (entry) {
        results.push({ packageName: pkg, entryPath: entry, root });
        seen.add(pkg);
      }
    }
  }
  return results;
}

export function discoveredPiPackagePaths(): readonly string[] {
  return discoverInstalledPiPackages().map((entry) => entry.entryPath);
}

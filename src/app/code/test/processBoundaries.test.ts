/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFileSync } from "node:child_process";
import { isAbsolute, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

function isFirstPartySrcImporter(
  rootDir: string,
  importer?: string,
  cwd: string = rootDir,
): boolean {
  if (!importer || importer.startsWith("\0")) return false;
  const resolvedRootSrc = resolve(rootDir, "src");
  const resolvedImporter = isAbsolute(importer) ? resolve(importer) : resolve(cwd, importer);
  const rel = relative(resolvedRootSrc, resolvedImporter).replace(/\\/g, "/");
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) return false;
  return !rel.split("/").includes("node_modules");
}

function listProgramFiles(configPath: string): string[] {
  const tscBin = resolve(process.cwd(), "node_modules/typescript/bin/tsc");
  const out = execFileSync(process.execPath, [tscBin, "-p", configPath, "--listFilesOnly"], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  return out
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

describe("process TypeScript boundaries", () => {
  it("distinguishes first-party src importers across Windows, POSIX, relative, and node_modules paths", () => {
    const winRoot = "C:\\repo";
    expect(isFirstPartySrcImporter(winRoot, "C:\\repo\\src\\app\\a.ts")).toBe(true);
    expect(isFirstPartySrcImporter(winRoot, "src/app/workbench/c.ts")).toBe(true);
    expect(isFirstPartySrcImporter(winRoot, "C:\\repo\\node_modules\\pkg\\src\\index.js")).toBe(false);
    expect(isFirstPartySrcImporter(winRoot, "C:\\repo\\src\\vendor\\node_modules\\x\\index.js")).toBe(false);
    expect(isFirstPartySrcImporter(winRoot, "C:\\other\\src\\foo.ts")).toBe(false);
    expect(isFirstPartySrcImporter(winRoot, "\0virtual:module")).toBe(false);
    expect(isFirstPartySrcImporter("/repo", "/repo/src/app/workbench/b.tsx")).toBe(true);
    expect(isFirstPartySrcImporter("/repo", "/repo/scripts/helper.ts")).toBe(false);
  });

  it("excludes Electron declaration files from Renderer program", () => {
    const files = listProgramFiles("src/app/code/tsconfig.renderer.json");
    expect(files.some((f) => f.endsWith("/electron.d.ts"))).toBe(false);
  });

  it("isolates preload and worker entry points in their respective programs", () => {
    const preloadFiles = listProgramFiles("src/app/code/tsconfig.preload.json");
    const workerFiles = listProgramFiles("src/app/code/tsconfig.worker.json");
    expect(preloadFiles.some((f) => f.endsWith("/electronPreload/index.ts"))).toBe(true);
    expect(preloadFiles.some((f) => f.endsWith("/agentSlot/workerEntry.ts"))).toBe(false);
    expect(workerFiles.some((f) => f.endsWith("/src/worker.ts"))).toBe(true);
    expect(workerFiles.some((f) => f.endsWith("/agentSlot/workerEntry.ts"))).toBe(true);
  });
});

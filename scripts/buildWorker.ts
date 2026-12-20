/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { resolve } from "node:path";
import { build } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";

const repoRoot = resolve(import.meta.dirname, "..");
const outDir = resolve(repoRoot, "dist/main");
const workerEntry = resolve(repoRoot, "src/worker.ts");

const nodeBuiltins = new Set<string>([
  ...builtinModules,
  ...builtinModules.map((m) => `node:${m}`),
]);

async function buildWorkerBundle(): Promise<void> {
  await build({
    configFile: false,
    root: repoRoot,
    plugins: [tsconfigPaths()],
    ssr: {
      target: "node",
    },
    build: {
      outDir,
      emptyOutDir: false,
      ssr: workerEntry,
      minify: false,
      rollupOptions: {
        external: (id: string, importer?: string) => {
          if (id === "electron" && importer) {
            console.warn(`[buildWorker] external 'electron' referenced by: ${importer}`);
          }
          if (nodeBuiltins.has(id) || id.startsWith("node:")) return true;
          if (
            id === "electron" ||
            id === "node-pty" ||
            id === "@vscode/ripgrep" ||
            id === "fflate" ||
            id === "playwright" ||
            id === "playwright-core" ||
            id.startsWith("@playwright/") ||
            id.startsWith("@earendil-works/pi-") ||
            id === "pino" ||
            id === "pino-roll" ||
            id === "pino-pretty"
          ) {
            return true;
          }
          return false;
        },
        output: {
          format: "es",
          entryFileNames: "worker.js",
          inlineDynamicImports: true,
        },
      },
    },
  });

  const outPath = resolve(outDir, "worker.js");
  const code = readFileSync(outPath, "utf8");
  const staticElectronImports = [
    ...code.matchAll(/import\s+[^;]*?from\s*["']electron["']|import\s*["']electron["']/g),
  ].map((m) => m[0]);

  if (staticElectronImports.length > 0) {
    throw new Error(
      `[buildWorker] worker.js contains forbidden static electron import(s):\n${staticElectronImports.join("\n")}`,
    );
  }
  console.log(`[buildWorker] Built standalone dist/main/worker.js (${code.length} bytes) with 0 electron imports.`);
}

void buildWorkerBundle();

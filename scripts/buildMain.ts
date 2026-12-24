/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { resolve } from "node:path";
import * as esbuild from "esbuild";

const repoRoot = resolve(import.meta.dirname, "..");
const mainOutDir = resolve(repoRoot, "dist/main");
const preloadOutDir = resolve(repoRoot, "dist/preload");
const tsconfigPath = resolve(repoRoot, "tsconfig.json");

const nodeBuiltins = new Set<string>([
  ...builtinModules,
  ...builtinModules.map((m) => `node:${m}`),
]);

const rootPkg = JSON.parse(readFileSync(resolve(repoRoot, "package.json"), "utf8")) as {
  dependencies?: Record<string, string>;
};

// Packages that use extensionless CJS subpath imports (e.g. `lodash/debounce`)
// fail under strict Node ESM resolution when left external; bundle them instead.
const BUNDLE_INTO_OUTPUT = new Set<string>(["lodash", "lodash.merge"]);

const EXTERNAL_PACKAGES = new Set<string>([
  "electron",
  "node-pty",
  "@vscode/ripgrep",
  "fflate",
  "playwright",
  "playwright-core",
  "bufferutil",
  "utf-8-validate",
  ...Object.keys(rootPkg.dependencies ?? {}).filter((name) => !BUNDLE_INTO_OUTPUT.has(name)),
]);

const EXTERNAL_PREFIXES = [
  "node:",
  "@playwright/",
  "@earendil-works/pi-",
];

function packageRootName(id: string): string {
  if (id.startsWith("@")) {
    const parts = id.split("/");
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : id;
  }
  return id.split("/")[0] ?? id;
}

function isExternalModule(id: string): boolean {
  if (nodeBuiltins.has(id)) return true;
  if (EXTERNAL_PREFIXES.some((prefix) => id.startsWith(prefix))) return true;
  if (EXTERNAL_PACKAGES.has(id)) return true;
  if (!id.startsWith(".") && !id.startsWith("/") && !id.includes(":")) {
    if (EXTERNAL_PACKAGES.has(packageRootName(id))) return true;
  }
  return false;
}

function rawAssetPlugin(): esbuild.Plugin {
  return {
    name: "app:raw-asset",
    setup(build) {
      build.onResolve({ filter: /\?raw$/ }, (args) => ({
        path: resolve(args.resolveDir, args.path.replace(/\?raw$/, "")),
        namespace: "app-raw-asset",
      }));
      build.onLoad({ filter: /.*/, namespace: "app-raw-asset" }, (args) => ({
        contents: readFileSync(args.path, "utf8"),
        loader: "text",
      }));
    },
  };
}

function externalPlugin(): esbuild.Plugin {
  return {
    name: "app:external-deps",
    setup(build) {
      build.onResolve({ filter: /.*/ }, (args) => {
        if (args.kind === "entry-point") return undefined;
        if (isExternalModule(args.path)) {
          return { path: args.path, external: true };
        }
        return undefined;
      });
    },
  };
}

async function buildMain(): Promise<void> {
  const staleChunksDir = resolve(mainOutDir, "chunks");
  if (existsSync(staleChunksDir)) {
    rmSync(staleChunksDir, { recursive: true, force: true });
  }
  mkdirSync(mainOutDir, { recursive: true });
  await esbuild.build({
    entryPoints: [resolve(repoRoot, "src/main.ts")],
    outfile: resolve(mainOutDir, "index.js"),
    bundle: true,
    platform: "node",
    target: "node22",
    format: "esm",
    tsconfig: tsconfigPath,
    sourcemap: false,
    minify: false,
    keepNames: true,
    banner: {
      js: 'import { createRequire as __ninsorCreateRequire } from "node:module"; const require = __ninsorCreateRequire(import.meta.url);',
    },
    plugins: [rawAssetPlugin(), externalPlugin()],
    logLevel: "warning",
  });
  console.log("[buildMain] Built dist/main/index.js (esbuild ESM)");
}

async function buildPreload(): Promise<void> {
  if (existsSync(preloadOutDir)) {
    rmSync(preloadOutDir, { recursive: true, force: true });
  }
  mkdirSync(preloadOutDir, { recursive: true });
  await esbuild.build({
    entryPoints: [resolve(repoRoot, "src/app/code/electronPreload/index.ts")],
    outfile: resolve(preloadOutDir, "index.cjs"),
    bundle: true,
    platform: "node",
    target: "node22",
    format: "cjs",
    tsconfig: tsconfigPath,
    sourcemap: false,
    minify: false,
    external: ["electron", "node:*", ...builtinModules],
    logLevel: "warning",
  });
  console.log("[buildMain] Built dist/preload/index.cjs (esbuild CJS)");
}

async function buildWorker(): Promise<void> {
  mkdirSync(mainOutDir, { recursive: true });
  const outPath = resolve(mainOutDir, "workerCore.js");
  await esbuild.build({
    entryPoints: [resolve(repoRoot, "src/worker.ts")],
    outfile: outPath,
    bundle: true,
    platform: "node",
    target: "node22",
    format: "esm",
    tsconfig: tsconfigPath,
    sourcemap: false,
    minify: false,
    keepNames: true,
    banner: {
      js: 'import { createRequire as __ninsorCreateRequire } from "node:module"; const require = __ninsorCreateRequire(import.meta.url);',
    },
    plugins: [rawAssetPlugin(), externalPlugin()],
    logLevel: "warning",
  });
  const code = readFileSync(outPath, "utf8");
  const staticElectronImports = [
    ...code.matchAll(/import\s+[^;]*?from\s*["']electron["']|import\s*["']electron["']/g),
  ].map((m) => m[0]);
  if (staticElectronImports.length > 0) {
    throw new Error(
      `[buildMain] worker.js contains forbidden static electron import(s):\n${staticElectronImports.join("\n")}`,
    );
  }
  writeFileSync(
    resolve(mainOutDir, "worker.js"),
    'import { registerAsarSupport } from "./asarSupport.js";\nregisterAsarSupport();\nawait import("./workerCore.js");\n',
    "utf8",
  );
  console.log(`[buildMain] Built dist/main/worker.js (${code.length} bytes core, 0 electron imports)`);
}

async function buildAsarSupport(): Promise<void> {
  mkdirSync(mainOutDir, { recursive: true });
  await esbuild.build({
    entryPoints: [resolve(repoRoot, "src/asarSupport.ts")],
    outfile: resolve(mainOutDir, "asarSupport.js"),
    bundle: true,
    platform: "node",
    target: "node22",
    format: "esm",
    tsconfig: tsconfigPath,
    sourcemap: false,
    minify: false,
    external: ["node:*", ...builtinModules],
    logLevel: "warning",
  });
  writeFileSync(
    resolve(mainOutDir, "bootstrap.js"),
    'import { registerAsarSupport } from "./asarSupport.js";\nregisterAsarSupport();\nawait import("./index.js");\n',
    "utf8",
  );
}

async function main(): Promise<void> {
  const only = process.argv[2];
  if (only === "worker") {
    await buildWorker();
  } else if (only === "main") {
    await buildMain();
  } else if (only === "preload") {
    await buildPreload();
  } else {
    await buildMain();
    await buildPreload();
    await buildWorker();
    await buildAsarSupport();
  }
}

void main();

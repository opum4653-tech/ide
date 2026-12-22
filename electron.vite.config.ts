/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { resolve } from "node:path";
import { defineConfig } from "electron-vite";
import tsconfigPaths from "vite-tsconfig-paths";

const repoRoot = import.meta.dirname;

export default defineConfig({
  main: {
    plugins: [tsconfigPaths()],
    build: {
      outDir: "dist/main",
      // Keep dist/main/worker.js built by scripts/buildWorker.ts in place.
      emptyOutDir: false,
      lib: {
        entry: {
          index: resolve(repoRoot, "src/main.ts"),
        },
        formats: ["es"],
      },
      rollupOptions: {
        external: [
          "electron",
          "node-pty",
          "@vscode/ripgrep",
          "fflate",
          "playwright",
          "playwright-core",
          /^@playwright\//,
          /^node:/,
          /^@earendil-works\/pi-/,
          "pino",
          "pino-roll",
          "pino-pretty",
        ],
        output: {
          entryFileNames: "[name].js",
          chunkFileNames: "chunks/[name]-[hash].js",
        },
      },
    },
  },

  preload: {
    plugins: [tsconfigPaths()],
    build: {
      outDir: "dist/preload",
      emptyOutDir: true,
      lib: {
        entry: resolve(repoRoot, "src/app/code/electronPreload/index.ts"),
        formats: ["cjs"],
      },
      rollupOptions: {
        external: ["electron", /^node:/],
      },
    },
  },
});

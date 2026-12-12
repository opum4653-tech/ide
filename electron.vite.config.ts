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
      emptyOutDir: true,
      lib: {
        entry: resolve(repoRoot, "src/main.ts"),
        fileName: "index",
        formats: ["es"],
      },
      rollupOptions: {
        external: [
          "electron",
          "node-pty",
          "@vscode/ripgrep",
          /^node:/,
          /^@earendil-works\/pi-/,
          "pino",
          "pino-roll",
          "pino-pretty",
        ],
        output: {
          entryFileNames: "index.js",
          inlineDynamicImports: true,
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

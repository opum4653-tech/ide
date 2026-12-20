/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { resolve } from "node:path";

import tsconfigPaths from "vite-tsconfig-paths";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    // The default Windows worker pool has triggered process-level native crashes.
    singleThread: process.platform === "win32",
    setupFiles: ["./vitest.setup.ts"],
    exclude: [...configDefaults.exclude, ".dev/**", "dist/**", "release/**"],
  },
  resolve: {
    alias: [
      { find: "@", replacement: resolve(import.meta.dirname, "src/app/workbench/browser") },
      { find: "@app/nls", replacement: resolve(import.meta.dirname, "src/app/nls.ts") },
      {
        find: /^monaco-editor$/,
        replacement: resolve(
          import.meta.dirname,
          "node_modules/monaco-editor/esm/vs/editor/editor.api.js",
        ),
      },
    ],
  },
});

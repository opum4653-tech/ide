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
    exclude: [...configDefaults.exclude, ".dev/**", "dist/**", "release/**"],
  },
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "src/app/workbench/browser"),
      "@app/nls": resolve(import.meta.dirname, "src/app/nls.ts"),
    },
  },
});

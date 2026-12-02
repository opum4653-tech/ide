/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { resolve } from "node:path";
import { defineConfig } from "vite";

const root = resolve(import.meta.dirname, "../../..");

export default defineConfig({
  resolve: {
    alias: {
      "@ninide/collaboration-protocol": resolve(root, "packages/collaboration/protocol/src/index.ts"),
      "@ninide/collaboration-task": resolve(root, "packages/collaboration/task/src/index.ts"),
      "@ninide/collaboration-evidence": resolve(root, "packages/collaboration/evidence/src/index.ts"),
      "@ninide/collaboration-coordinator": resolve(root, "packages/collaboration/coordinator/src/index.ts"),
      "@ninide/collaboration-network": resolve(root, "packages/collaboration/network/src/index.ts"),
      "@ninide/collaboration-inbox": resolve(root, "packages/collaboration/inbox/src/index.ts"),
      "@ninide/collaboration-room": resolve(root, "packages/collaboration/room/src/index.ts"),
    },
  },
  ssr: { noExternal: true },
  build: {
    outDir: process.env.NINIDE_PROCESS_WORKER_OUT ?? resolve(root, "dist/collaboration-process-worker"),
    emptyOutDir: true,
    ssr: resolve(root, "src/ninide/code/electronMain/collaboration/collaborationProcessWorker.ts"),
    target: "node20",
    rollupOptions: {
      external: ["ws"],
      output: { entryFileNames: "collaboration-process-worker.mjs" },
    },
    ssrEmitAssets: false,
  },
});

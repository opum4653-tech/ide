/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { resolve } from "node:path";
import { defineConfig } from "vite";

const root = resolve(import.meta.dirname, "../../..");

export default defineConfig({
  resolve: {
    alias: {
      "@app/collaboration-protocol": resolve(root, "packages/collaboration/protocol/src/index.ts"),
      "@app/collaboration-task": resolve(root, "packages/collaboration/task/src/index.ts"),
      "@app/collaboration-evidence": resolve(root, "packages/collaboration/evidence/src/index.ts"),
      "@app/collaboration-coordinator": resolve(root, "packages/collaboration/coordinator/src/index.ts"),
      "@app/collaboration-network": resolve(root, "packages/collaboration/network/src/index.ts"),
      "@app/collaboration-inbox": resolve(root, "packages/collaboration/inbox/src/index.ts"),
      "@app/collaboration-room": resolve(root, "packages/collaboration/room/src/index.ts"),
    },
  },
  ssr: { noExternal: true },
  build: {
    outDir: process.env.APP_PROCESS_WORKER_OUT ?? resolve(root, "dist/collaboration-process-worker"),
    emptyOutDir: true,
    ssr: resolve(root, "src/app/code/electronMain/collaboration/collaborationProcessWorker.ts"),
    target: "node20",
    rollupOptions: {
      external: ["ws"],
      output: { entryFileNames: "collaboration-process-worker.mjs" },
    },
    ssrEmitAssets: false,
  },
});

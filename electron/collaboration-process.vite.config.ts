import { resolve } from "node:path";
import { defineConfig } from "vite";

const root = resolve(import.meta.dirname, "..");

export default defineConfig({
  resolve: {
    alias: {
      "@ninide/collaboration-protocol": resolve(root, "packages/collaboration/ninide-protocol/src/index.ts"),
      "@ninide/collaboration-task": resolve(root, "packages/collaboration/ninide-task/src/index.ts"),
      "@ninide/collaboration-evidence": resolve(root, "packages/collaboration/ninide-evidence/src/index.ts"),
      "@ninide/collaboration-coordinator": resolve(root, "packages/collaboration/ninide-coordinator/src/index.ts"),
      "@ninide/collaboration-network": resolve(root, "packages/collaboration/ninide-network/src/index.ts"),
      "@ninide/collaboration-inbox": resolve(root, "packages/collaboration/ninide-inbox/src/index.ts"),
      "@ninide/collaboration-room": resolve(root, "packages/collaboration/ninide-room/src/index.ts"),
    },
  },
  ssr: { noExternal: true },
  build: {
    outDir: process.env.NINIDE_PROCESS_WORKER_OUT ?? resolve(root, "dist/collaboration-process-worker"),
    emptyOutDir: true,
    ssr: resolve(root, "electron/main/collaboration/collaboration-process-worker.ts"),
    target: "node20",
    rollupOptions: {
      external: ["ws"],
      output: { entryFileNames: "collaboration-process-worker.mjs" },
    },
    ssrEmitAssets: false,
  },
});

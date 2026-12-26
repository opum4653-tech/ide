/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from ByteDance DeerFlow (`deerflow/tools/builtins/list_uploaded_files_tool.py`):
 *  Copyright (c) 2025 ByteDance Ltd. and/or its affiliates — MIT License.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import { product } from "@app/product";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { resolveActiveCwd, resolveToolPath } from "../../fs/workspace/paths";
import { registerGuardedTool } from "../../common/toolSafety";

export function registerUploadedFilesTool(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "listUploadedFiles",
    label: "List Uploaded Files",
    description:
      "List user-uploaded or session attachment files inside the workspace uploads directory.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        directory: {
          type: "string",
          description: `Optional relative uploads directory (defaults to ${product.dataFolderName}/uploads)`,
        },
      },
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const relDir = typeof params.directory === "string" && params.directory.trim() ? params.directory.trim() : `${product.dataFolderName}/uploads`;
      const targetDir = resolveToolPath(activeCwd, relDir);
      if (!existsSync(targetDir)) {
        return {
          content: [{ type: "text", text: JSON.stringify({ directory: relDir, files: [] }) }],
          details: { ok: true, count: 0 },
        };
      }

      const entries = await readdir(targetDir, { withFileTypes: true });
      const files: Array<{ name: string; relativePath: string; sizeBytes: number; modifiedAt: string }> = [];
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const full = join(targetDir, entry.name);
        const info = await stat(full);
        files.push({
          name: entry.name,
          relativePath: relative(activeCwd, full).replace(/\\/g, "/"),
          sizeBytes: info.size,
          modifiedAt: info.mtime.toISOString(),
        });
      }

      return {
        content: [{ type: "text", text: JSON.stringify({ directory: relDir, files }) }],
        details: { ok: true, count: files.length },
      };
    },
  });
}

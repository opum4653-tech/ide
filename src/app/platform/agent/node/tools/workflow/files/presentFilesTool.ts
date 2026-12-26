/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from ByteDance DeerFlow (`deerflow/tools/builtins/present_file_tool.py`):
 *  Copyright (c) 2025 ByteDance Ltd. and/or its affiliates — MIT License.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { extname, relative } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { resolveActiveCwd, resolveToolPath } from "../../fs/workspace/paths";
import { registerGuardedTool } from "../../common/toolSafety";

const MIME_BY_EXT: Record<string, string> = {
  ".md": "text/markdown",
  ".txt": "text/plain",
  ".json": "application/json",
  ".csv": "text/csv",
  ".html": "text/html",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".zip": "application/zip",
};

export function registerPresentFilesTool(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "presentFiles",
    label: "Present Deliverable Files",
    description:
      "Validate and present workspace deliverable files to the user with size, MIME type, and SHA-256 digest metadata.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        filepaths: {
          type: "array",
          items: { type: "string" },
          description: "List of workspace-relative or confined absolute file paths to present",
        },
      },
      required: ["filepaths"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const rawPaths = Array.isArray(params.filepaths) ? params.filepaths.map(String) : [];
      if (rawPaths.length === 0) {
        return {
          content: [{ type: "text", text: JSON.stringify({ error: "filepaths must be non-empty" }) }],
          isError: true,
          details: { ok: false },
        };
      }

      const presented: Array<{
        path: string;
        relativePath: string;
        sizeBytes: number;
        mimeType: string;
        sha256: string;
      }> = [];
      const errors: Array<{ path: string; error: string }> = [];

      for (const raw of rawPaths.slice(0, 20)) {
        try {
          const abs = resolveToolPath(activeCwd, raw);
          const info = await stat(abs);
          if (!info.isFile()) {
            errors.push({ path: raw, error: "Not a regular file" });
            continue;
          }
          const buf = info.size <= 16 * 1024 * 1024 ? await readFile(abs) : Buffer.alloc(0);
          const sha256 = buf.length > 0 ? createHash("sha256").update(buf).digest("hex") : "skipped-large-file";
          const ext = extname(abs).toLowerCase();
          presented.push({
            path: abs,
            relativePath: relative(activeCwd, abs).replace(/\\/g, "/"),
            sizeBytes: info.size,
            mimeType: MIME_BY_EXT[ext] ?? "application/octet-stream",
            sha256,
          });
        } catch (err) {
          errors.push({ path: raw, error: err instanceof Error ? err.message : String(err) });
        }
      }

      return {
        content: [{ type: "text", text: JSON.stringify({ presented, errors }) }],
        details: { ok: errors.length === 0, presentedCount: presented.length },
      };
    },
  });
}

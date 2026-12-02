/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readdir, readFile, readlink } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import { createPatch } from "diff";
import { registerGuardedTool } from "../toolSafety";
import { loadWorkspaceIgnore, resolveToolPath } from "./paths";

const lookupMime = (createRequire(import.meta.url)("mime-types") as { lookup(p: string): string | false }).lookup;

async function hashFile(absPath: string, algorithm: string): Promise<{ digest: string; bytes: number }> {
  return new Promise((resolvePromise, rejectPromise) => {
    const hash = createHash(algorithm);
    let bytes = 0;
    const stream = createReadStream(absPath);
    stream.on("data", (chunk: Buffer | string) => {
      bytes += Buffer.byteLength(chunk);
      hash.update(chunk);
    });
    stream.on("error", rejectPromise);
    stream.on("end", () => resolvePromise({ digest: hash.digest("hex"), bytes }));
  });
}

export function registerFsInspectTools(pi: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(pi, {
    name: "fsStat",
    label: "Stat metadata",
    description: "Inspect file or directory metadata: size, timestamps, permissions, symlink target, and MIME type.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Target file or directory path" },
      },
      required: ["path"],
    },
    execute: async (_id, params) => {
      const absPath = resolveToolPath(baseCwd, params.path);
      const st = await lstat(absPath);
      const kind = st.isSymbolicLink() ? "symlink" : st.isDirectory() ? "directory" : st.isFile() ? "file" : "other";
      const symlinkTarget = st.isSymbolicLink() ? await readlink(absPath).catch(() => undefined) : undefined;
      const detectedMime = kind === "file" ? (lookupMime(absPath) || "application/octet-stream") : undefined;
      const metadata = {
        path: absPath,
        kind,
        sizeBytes: st.size,
        modeOctal: `0${(st.mode & 0o777).toString(8)}`,
        createdAt: st.birthtime.toISOString(),
        modifiedAt: st.mtime.toISOString(),
        accessedAt: st.atime.toISOString(),
        ...(symlinkTarget ? { symlinkTarget } : {}),
        ...(detectedMime ? { mimeType: detectedMime } : {}),
      };
      return {
        content: [{ type: "text", text: JSON.stringify(metadata, null, 2) }],
        details: { ok: true, ...metadata },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "fsTree",
    label: "Directory tree",
    description: "Render a bounded workspace directory tree respecting .gitignore and .ninideignore.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Root directory (defaults to workspace root)" },
        maxDepth: { type: "number", description: "Maximum traversal depth (1-8, default 3)" },
        maxEntries: { type: "number", description: "Maximum entries to list (default 250)" },
        includeIgnored: { type: "boolean", description: "Include ignored entries like node_modules (default false)" },
      },
    },
    execute: async (_id, params, signal) => {
      const rootDir = resolveToolPath(baseCwd, params.path);
      const maxDepth = Math.max(1, Math.min(8, Number(params.maxDepth ?? 3)));
      const maxEntries = Math.max(10, Math.min(1000, Number(params.maxEntries ?? 250)));
      const includeIgnored = Boolean(params.includeIgnored);
      const ig = includeIgnored ? null : loadWorkspaceIgnore(baseCwd);
      const lines: string[] = [];
      let truncated = false;

      async function walk(dir: string, depth: number, prefix: string): Promise<void> {
        if (signal?.aborted || lines.length >= maxEntries) {
          if (lines.length >= maxEntries) truncated = true;
          return;
        }
        const entries = await readdir(dir, { withFileTypes: true });
        entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
        const visible = entries.filter((entry) => {
          if (!ig) return true;
          const rel = relative(baseCwd, join(dir, entry.name)).replace(/\\/g, "/");
          if (!rel || rel.startsWith("..")) return true;
          return !ig.ignores(entry.isDirectory() ? `${rel}/` : rel);
        });
        for (let i = 0; i < visible.length; i += 1) {
          if (lines.length >= maxEntries) {
            truncated = true;
            return;
          }
          const entry = visible[i]!;
          const isLast = i === visible.length - 1;
          const branch = isLast ? "└── " : "├── ";
          const label = entry.isDirectory() ? `${entry.name}/` : entry.name;
          lines.push(`${prefix}${branch}${label}`);
          if (entry.isDirectory() && depth < maxDepth) {
            await walk(join(dir, entry.name), depth + 1, `${prefix}${isLast ? "    " : "│   "}`);
          }
        }
      }

      await walk(rootDir, 1, "");
      const header = `${rootDir} (${lines.length} entries${truncated ? ", truncated" : ""})`;
      return {
        content: [{ type: "text", text: `${header}\n${lines.join("\n")}` }],
        details: { ok: true, rootDir, count: lines.length, truncated },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "fsHash",
    label: "File checksum",
    description: "Compute SHA-256, SHA-512, or MD5 checksum for a file.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Target file path" },
        algorithm: { type: "string", enum: ["sha256", "sha512", "md5"], description: "Hash algorithm (default sha256)" },
      },
      required: ["path"],
    },
    execute: async (_id, params) => {
      const absPath = resolveToolPath(baseCwd, params.path);
      const algorithm =
        params.algorithm === "sha512" || params.algorithm === "md5" ? params.algorithm : "sha256";
      const { digest, bytes } = await hashFile(absPath, algorithm);
      return {
        content: [{ type: "text", text: `${algorithm}: ${digest}  ${absPath} (${bytes} bytes)` }],
        details: { ok: true, algorithm, digest, bytes, path: absPath },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "fsDiff",
    label: "Diff preview",
    description: "Compare an existing file with proposed new content or another file cleanly without writing to disk.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Original file path" },
        proposedContent: { type: "string", description: "Proposed replacement text" },
        compareWithPath: { type: "string", description: "Optional second file path to compare against" },
      },
      required: ["path"],
    },
    execute: async (_id, params) => {
      const leftPath = resolveToolPath(baseCwd, params.path);
      const leftText = await readFile(leftPath, "utf8");
      let rightLabel = "proposed";
      let rightText: string;
      if (typeof params.compareWithPath === "string" && params.compareWithPath.trim()) {
        const rightPath = resolveToolPath(baseCwd, params.compareWithPath);
        rightLabel = rightPath;
        rightText = await readFile(rightPath, "utf8");
      } else if (typeof params.proposedContent === "string") {
        rightText = params.proposedContent;
      } else {
        throw new Error("Provide either 'proposedContent' or 'compareWithPath'");
      }
      const patch = createPatch(leftPath, leftText, rightText, "original", rightLabel);
      return {
        content: [{ type: "text", text: patch }],
        details: { ok: true, path: leftPath, changed: leftText !== rightText },
      };
    },
  });
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readdir, readFile, readlink } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import { createPatch } from "diff";
import { registerGuardedTool } from "../../common/toolSafety";
import { loadWorkspaceIgnore, resolveActiveCwd } from "../workspace/paths";
import { resolveScopedToolPath } from "../workspace/scopedPaths";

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

export function registerFsInspectTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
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
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const absPath = resolveScopedToolPath(resolveActiveCwd(baseCwd, ctx), params.path, { ctx, mode: "read" });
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

  registerGuardedTool(ninsorAgent, {
    name: "fsTree",
    label: "Directory tree",
    description: "Render a bounded workspace directory tree respecting .gitignore and .appignore.",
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
    execute: async (_id, params, signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const rootDir = resolveScopedToolPath(activeCwd, params.path, { ctx, mode: "read" });
      const maxDepth = Math.max(1, Math.min(8, Number(params.maxDepth ?? 3)));
      const maxEntries = Math.max(10, Math.min(1000, Number(params.maxEntries ?? 250)));
      const includeIgnored = Boolean(params.includeIgnored);
      const ig = includeIgnored ? null : loadWorkspaceIgnore(activeCwd);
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
          const rel = relative(activeCwd, join(dir, entry.name)).replace(/\\/g, "/");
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

  registerGuardedTool(ninsorAgent, {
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
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const absPath = resolveScopedToolPath(resolveActiveCwd(baseCwd, ctx), params.path, { ctx, mode: "read" });
      const algorithm =
        params.algorithm === "sha512" || params.algorithm === "md5" ? params.algorithm : "sha256";
      const { digest, bytes } = await hashFile(absPath, algorithm);
      return {
        content: [{ type: "text", text: `${algorithm}: ${digest}  ${absPath} (${bytes} bytes)` }],
        details: { ok: true, algorithm, digest, bytes, path: absPath },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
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
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const leftPath = resolveScopedToolPath(activeCwd, params.path, { ctx, mode: "read" });
      const leftText = await readFile(leftPath, "utf8");
      let rightLabel = "proposed";
      let rightText: string;
      if (typeof params.compareWithPath === "string" && params.compareWithPath.trim()) {
        const rightPath = resolveScopedToolPath(activeCwd, params.compareWithPath, { ctx, mode: "read" });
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

  registerGuardedTool(ninsorAgent, {
    name: "compareFiles",
    label: "Compare two files",
    description:
      "Compare two workspace files side-by-side as a bounded unified diff (supports ignoreWhitespace and binary guards).",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        pathA: { type: "string", description: "Original (first) file path" },
        pathB: { type: "string", description: "Modified (second) file path" },
        ignoreWhitespace: { type: "boolean", description: "Ignore trailing whitespace differences (default false)" },
      },
      required: ["pathA", "pathB"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const pathA = resolveScopedToolPath(activeCwd, params.pathA, { ctx, mode: "read" });
      const pathB = resolveScopedToolPath(activeCwd, params.pathB, { ctx, mode: "read" });
      if (pathA === pathB) {
        throw new Error(`Both paths point to the same file (${pathA}).`);
      }
      const [bufA, bufB] = await Promise.all([readFile(pathA), readFile(pathB)]);
      if (bufA.includes(0) || bufB.includes(0)) {
        throw new Error("Cannot diff binary files with compareFiles.");
      }
      const ignoreWs = Boolean(params.ignoreWhitespace);
      const textA = bufA.toString("utf8");
      const textB = bufB.toString("utf8");
      const norm = (s: string) =>
        ignoreWs
          ? s.replace(/\r\n/g, "\n").split("\n").map((l) => l.trimEnd()).join("\n")
          : s.replace(/\r\n/g, "\n");
      if (norm(textA) === norm(textB)) {
        return {
          content: [{ type: "text", text: `The files are identical${ignoreWs ? " (ignoring whitespace)" : ""}: ${pathA} and ${pathB}` }],
          details: { ok: true, identical: true, pathA, pathB },
        };
      }
      const patch = createPatch(pathA, textA, textB, pathA, pathB, { context: 3 });
      const lines = patch.split(/\r?\n/);
      const maxLines = 800;
      const truncated = lines.length > maxLines;
      const rendered = truncated ? `${lines.slice(0, maxLines).join("\n")}\n... [truncated ${lines.length - maxLines} diff lines]` : patch;
      return {
        content: [{ type: "text", text: rendered }],
        details: { ok: true, identical: false, truncated, pathA, pathB, lines: lines.length },
      };
    },
  });
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, resolve } from "node:path";

export interface DirectoryListingResult {
  content: Array<{ type: "text"; text: string }>;
  details: {
    ok: true;
    kind: "directory";
    path: string;
    count: number;
    truncated: boolean;
  };
}

/**
 * Resolves a `read` candidate path the same way a file read would: expands `~`,
 * keeps absolute paths, and resolves relative paths against the active workspace CWD.
 */
export function resolveReadCandidatePath(rawPath: string, cwd: string): string {
  const trimmed = rawPath.trim();
  const expanded =
    trimmed === "~"
      ? homedir()
      : trimmed.startsWith("~/") || trimmed.startsWith("~\\")
        ? resolve(homedir(), trimmed.slice(2))
        : trimmed;
  return isAbsolute(expanded) ? resolve(expanded) : resolve(cwd, expanded);
}

/**
 * Returns a sorted directory listing when `absPath` is a directory, otherwise null.
 * Used by `read` overrides so a directory read never throws EISDIR.
 */
export async function readDirectoryListing(absPath: string): Promise<DirectoryListingResult | null> {
  const st = await stat(absPath).catch(() => null);
  if (!st?.isDirectory()) return null;
  const entries = await readdir(absPath, { withFileTypes: true }).catch(() => null);
  if (!entries) return null;
  entries.sort(
    (a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name),
  );
  const maxItems = 250;
  const truncated = entries.length > maxItems;
  const listed = entries
    .slice(0, maxItems)
    .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name));
  if (truncated) {
    listed.push(`... [${entries.length - maxItems} more entries; use 'ls' or 'find']`);
  }
  return {
    content: [
      {
        type: "text",
        text: `Directory listing for ${absPath} (read a file path to view contents):\n${listed.join("\n") || "(empty directory)"}`,
      },
    ],
    details: {
      ok: true,
      kind: "directory",
      path: absPath,
      count: entries.length,
      truncated,
    },
  };
}

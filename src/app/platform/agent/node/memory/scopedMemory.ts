/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { agentHome } from "@app/storage";
import { product } from "@app/product";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";

export type ScopedMemoryCommand =
  | { command: "view"; path: string; view_range?: [number, number] }
  | { command: "create"; path: string; file_text: string }
  | { command: "str_replace"; path: string; old_str: string; new_str: string }
  | { command: "insert"; path: string; insert_line: number; insert_text?: string; new_str?: string }
  | { command: "delete"; path: string }
  | { command: "rename"; old_path?: string; path?: string; new_path: string };

const MAX_LIST_DEPTH = 3;

export function sanitizeMemorySessionId(sessionId?: string): string {
  const clean = (sessionId || "default").replace(/[^a-zA-Z0-9._-]/g, "_");
  return clean || "default";
}

export function resolveMemoryVirtualPath(
  virtualPath: string,
  baseCwd: string,
  sessionId?: string,
  userMemoryRoot = join(agentHome(), "memories"),
): { absPath: string; scope: "user" | "repo" | "session"; normalizedVirtual: string } {
  const raw = (virtualPath || "").trim().replace(/\\/g, "/");
  if (!raw.startsWith("/memories")) {
    throw new Error("All memory paths must start with /memories/");
  }
  const normalizedVirtual = raw === "/memories" ? "/memories/" : raw;
  const segments = normalizedVirtual.split("/").filter(Boolean);
  if (segments[0] !== "memories" || segments.some((s) => s === "." || s === "..")) {
    throw new Error("Path traversal or invalid segments are not allowed in memory paths.");
  }

  let rootDir: string;
  let relSegments: string[];
  let scope: "user" | "repo" | "session";

  if (segments[1] === "repo") {
    scope = "repo";
    rootDir = resolve(join(baseCwd, product.dataFolderName, "memories"));
    relSegments = segments.slice(2);
  } else if (segments[1] === "session") {
    scope = "session";
    rootDir = resolve(join(agentHome(), "memories-session", sanitizeMemorySessionId(sessionId)));
    relSegments = segments.slice(2);
  } else {
    scope = "user";
    rootDir = resolve(userMemoryRoot);
    relSegments = segments.slice(1);
  }

  const absPath = resolve(join(rootDir, ...relSegments));
  const rel = relative(rootDir, absPath);
  if (rel.startsWith("..") || rel.includes("..")) {
    throw new Error("Resolved memory path escapes root scope.");
  }
  return { absPath, scope, normalizedVirtual };
}

async function listMemoryTree(dir: string, virtualPrefix: string, depth = 0): Promise<string[]> {
  if (!existsSync(dir) || depth > MAX_LIST_DEPTH) return [];
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
  const out: string[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const childAbs = join(dir, entry.name);
    const childVirt = `${virtualPrefix.replace(/\/$/, "")}/${entry.name}`;
    if (entry.isDirectory()) {
      out.push(`${childVirt}/`);
      if (depth < MAX_LIST_DEPTH) {
        out.push(...(await listMemoryTree(childAbs, childVirt, depth + 1)));
      }
    } else if (entry.isFile()) {
      const st = await stat(childAbs).catch(() => null);
      out.push(`${childVirt} (${st ? `${st.size}B` : "file"})`);
    }
  }
  return out;
}

export async function executeScopedMemoryCommand(
  params: ScopedMemoryCommand,
  baseCwd: string,
  sessionId?: string,
  userMemoryRoot?: string,
): Promise<string> {
  switch (params.command) {
    case "view": {
      const { absPath, normalizedVirtual } = resolveMemoryVirtualPath(params.path, baseCwd, sessionId, userMemoryRoot);
      if (normalizedVirtual === "/memories/" && !existsSync(absPath)) {
        return "(no memories stored yet under /memories/)";
      }
      if (!existsSync(absPath)) {
        throw new Error(`Memory path does not exist: ${params.path}`);
      }
      const st = await stat(absPath);
      if (st.isDirectory()) {
        const items = await listMemoryTree(absPath, normalizedVirtual);
        if (normalizedVirtual === "/memories/") {
          const repoRoot = resolveMemoryVirtualPath("/memories/repo/", baseCwd, sessionId, userMemoryRoot).absPath;
          const sessRoot = resolveMemoryVirtualPath("/memories/session/", baseCwd, sessionId, userMemoryRoot).absPath;
          const repoItems = await listMemoryTree(repoRoot, "/memories/repo");
          const sessItems = await listMemoryTree(sessRoot, "/memories/session");
          const combined = [...items, ...repoItems, ...sessItems];
          return combined.length > 0
            ? `Directory ${normalizedVirtual}:\n${combined.join("\n")}`
            : "(no memories stored yet)";
        }
        return items.length > 0 ? `Directory ${normalizedVirtual}:\n${items.join("\n")}` : `(empty directory ${normalizedVirtual})`;
      }
      const raw = await readFile(absPath, "utf8");
      const lines = raw.split(/\r?\n/);
      if (Array.isArray(params.view_range) && params.view_range.length === 2) {
        const start = Math.max(1, Math.floor(params.view_range[0]));
        const end = params.view_range[1] === -1 ? lines.length : Math.min(lines.length, Math.floor(params.view_range[1]));
        return lines
          .slice(start - 1, end)
          .map((l, idx) => `${start + idx}: ${l}`)
          .join("\n");
      }
      return lines.map((l, idx) => `${idx + 1}: ${l}`).join("\n");
    }
    case "create": {
      const { absPath } = resolveMemoryVirtualPath(params.path, baseCwd, sessionId, userMemoryRoot);
      await mkdir(dirname(absPath), { recursive: true });
      await writeFile(absPath, String(params.file_text ?? ""), "utf8");
      return `Created memory file ${params.path}`;
    }
    case "str_replace": {
      const { absPath } = resolveMemoryVirtualPath(params.path, baseCwd, sessionId, userMemoryRoot);
      if (!existsSync(absPath)) throw new Error(`Memory file does not exist: ${params.path}`);
      const content = await readFile(absPath, "utf8");
      const oldStr = String(params.old_str ?? "");
      if (!oldStr) throw new Error("old_str must be non-empty.");
      const matches = content.split(oldStr).length - 1;
      if (matches === 0) throw new Error(`old_str not found in ${params.path}.`);
      if (matches > 1) throw new Error(`old_str matched ${matches} times in ${params.path}; provide a unique match.`);
      const next = content.replace(oldStr, String(params.new_str ?? ""));
      await writeFile(absPath, next, "utf8");
      return `Updated ${params.path}`;
    }
    case "insert": {
      const { absPath } = resolveMemoryVirtualPath(params.path, baseCwd, sessionId, userMemoryRoot);
      if (!existsSync(absPath)) throw new Error(`Memory file does not exist: ${params.path}`);
      const raw = await readFile(absPath, "utf8");
      const lines = raw.split(/\r?\n/);
      const insertText = String(params.insert_text ?? params.new_str ?? "");
      const idx = Math.max(0, Math.min(lines.length, Math.floor(Number(params.insert_line ?? 0))));
      lines.splice(idx, 0, ...insertText.split(/\r?\n/));
      await writeFile(absPath, lines.join("\n"), "utf8");
      return `Inserted text at line ${idx} in ${params.path}`;
    }
    case "delete": {
      const { absPath } = resolveMemoryVirtualPath(params.path, baseCwd, sessionId, userMemoryRoot);
      if (!existsSync(absPath)) throw new Error(`Memory path does not exist: ${params.path}`);
      await unlink(absPath);
      return `Deleted ${params.path}`;
    }
    case "rename": {
      const srcVirtual = params.old_path || params.path || "";
      const { absPath: srcAbs } = resolveMemoryVirtualPath(srcVirtual, baseCwd, sessionId, userMemoryRoot);
      const { absPath: dstAbs } = resolveMemoryVirtualPath(params.new_path, baseCwd, sessionId, userMemoryRoot);
      if (!existsSync(srcAbs)) throw new Error(`Source memory file does not exist: ${srcVirtual}`);
      await mkdir(dirname(dstAbs), { recursive: true });
      await rename(srcAbs, dstAbs);
      return `Renamed ${srcVirtual} -> ${params.new_path}`;
    }
  }
}

export async function formatScopedMemoryDirectoryHint(
  baseCwd: string,
  sessionId?: string,
  userMemoryRoot?: string,
): Promise<string> {
  const userDir = resolveMemoryVirtualPath("/memories/", baseCwd, sessionId, userMemoryRoot).absPath;
  const repoDir = resolveMemoryVirtualPath("/memories/repo/", baseCwd, sessionId, userMemoryRoot).absPath;
  const [userItems, repoItems] = await Promise.all([
    listMemoryTree(userDir, "/memories"),
    listMemoryTree(repoDir, "/memories/repo"),
  ]);
  const all = [...userItems, ...repoItems].slice(0, 24);
  if (all.length === 0) return "";
  return [
    "<memories>",
    "Persistent memory files available via `memory` tool (scopes: `/memories/` user, `/memories/repo/` workspace, `/memories/session/` session):",
    ...all.map((item) => `- ${item}`),
    "</memories>",
  ].join("\n");
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, readFileSync, statSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { performance } from "node:perf_hooks";
import ignore from "ignore";
import { getAgentRuntimeConfig } from "../../../../../../packages/agents/main/src/core/agentRuntimeConfig";

const SENSITIVE_FILE_RE = /(?:^|\/)(\.env(?:\.[^/]+)?|id_rsa|id_ed25519|.*\.(?:pem|key|p12|pfx|keystore))$/iu;

const execFileAsync = promisify(execFile);

export interface WorkspaceSearchHit {
   
  kind: "file" | "symbol" | "folder";
   
  path: string;
   
  absPath: string;
   
  preview: string;
   
  score: number;
}

export interface WorkspaceSearchOptions {
   
  cwd: string;
   
  limit?: number;
   
  timeoutMs?: number;
   
  kinds?: ReadonlyArray<WorkspaceSearchHit["kind"]>;
}

const BASE_IGNORES = [
  "node_modules",
  ".git",
  "dist",
  "build",
  "out",
  ".next",
  ".turbo",
  ".cache",
  "coverage",
  ".moon",
  ".worktrees",
  "__snapshots__",
];

function createWorkspaceIgnoreFilter(cwd: string) {
  const ig = ignore().add(BASE_IGNORES);
  try {
    const gitignorePath = join(cwd, ".gitignore");
    if (existsSync(gitignorePath)) {
      const content = statSync(gitignorePath).size < 256_000 ? readFileSync(gitignorePath, "utf8") : "";
      if (content) ig.add(content);
    }
  } catch {
    // ignore unreadable .gitignore
  }
  return ig;
}

function isBinaryPath(path: string): boolean {
  const lower = path.toLowerCase();
  return /\.(png|jpe?g|gif|webp|ico|pdf|zip|tar|gz|wasm|map|bin|so|dll|dylib|class|jar|exe|mp[34]|mov|avi|mkv|woff2?|ttf|otf|eot)$/i.test(lower);
}

export async function workspaceSearch(
  query: string,
  opts: WorkspaceSearchOptions,
): Promise<{ hits: WorkspaceSearchHit[]; duration_ms: number; source: "rg" | "grep" | "walk" | "none" }> {
  const start = performance.now();
  const limit = Math.max(1, Math.min(opts.limit ?? 30, 100));
  const timeoutMs = Math.max(100, Math.min(opts.timeoutMs ?? 1500, 10_000));
  const cwd = resolve(opts.cwd);
  if (!existsSync(cwd)) {
    return { hits: [], duration_ms: performance.now() - start, source: "none" };
  }
  const q = query.trim();

  if (q.length === 0) {
    return await listTopLevel(cwd, limit, start);
  }

  const runtimeCfg = getAgentRuntimeConfig();
  if (runtimeCfg.indexForInstantGrep) {
    try {
      const { getUnifiedSearchEngine } = await import("../search/searchEngine");
      const engine = getUnifiedSearchEngine();
      const ws = engine.getOrCreateWorkspace(cwd);
      await ws.pathIndex.ensureBuilt();
      if (ws.pathIndex.isWarm()) {
        const entries = ws.pathIndex.searchPaths({ pattern: q, limit });
        const hits: WorkspaceSearchHit[] = [];
        for (const e of entries) {
          if (runtimeCfg.autoShieldSensitiveFiles && SENSITIVE_FILE_RE.test(e.relPath)) continue;
          const kind: WorkspaceSearchHit["kind"] = "file";
          if (opts.kinds && !opts.kinds.includes(kind)) continue;
          hits.push({
            kind,
            path: e.relPath,
            absPath: resolve(cwd, e.relPath).replace(/\\/g, "/"),
            preview: e.relPath,
            score: e.matchScore,
          });
        }
        return { hits, duration_ms: performance.now() - start, source: "rg" };
      }
    } catch {
      // Fall back to direct ripgrep listing below
    }
  }

  const allFiles = runtimeCfg.indexForInstantGrep
    ? await listFilesWithRipgrep(cwd, timeoutMs, runtimeCfg.ignoreSymlinks)
    : undefined;
  if (allFiles !== undefined) {
    const filtered = runtimeCfg.autoShieldSensitiveFiles
      ? allFiles.filter((p) => !SENSITIVE_FILE_RE.test(p.replace(/\\/g, "/")))
      : allFiles;
    const hits = scoreAndFilter(filtered, q, cwd, limit, opts.kinds);
    return { hits, duration_ms: performance.now() - start, source: "rg" };
  }

  try {
    const { stdout } = await execFileAsync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
      cwd,
      timeout: timeoutMs,
      maxBuffer: 16 * 1024 * 1024,
    });
    const files = stdout.split(/\r?\n/u).filter(Boolean);
    const hits = scoreAndFilter(files, q, cwd, limit, opts.kinds);
    return { hits, duration_ms: performance.now() - start, source: "grep" };
  } catch (error) {
    const stderr = errorOutput(error, "stderr");
    if (!isMissingExecutable(error) && !/not a git repository/i.test(stderr)) {
      throw error;
    }
  }

  const hits = await walkAndFilter(cwd, q, limit, timeoutMs, opts.kinds);
  return { hits, duration_ms: performance.now() - start, source: "walk" };
}

async function listFilesWithRipgrep(cwd: string, timeoutMs: number, ignoreSymlinks = false): Promise<string[] | undefined> {
  let bundledPath: string;
  try {
    bundledPath = (await import("@vscode/ripgrep")).rgPath.replace(/\.asar([\\/])/i, ".asar.unpacked$1");
  } catch (error) {
    if (!(error instanceof Error) || !error.message.startsWith("Could not find @vscode/ripgrep-")) {
      throw error;
    }
    bundledPath = "rg";
  }

  const commands = bundledPath === "rg" ? ["rg"] : [bundledPath, "rg"];
  for (const command of commands) {
    try {
      const args = [
        "--files",
        "--hidden",
        ...(ignoreSymlinks ? ["--no-follow"] : ["--follow"]),
        "-g", "!node_modules",
        "-g", "!.git",
        "-g", "!.dev",
        "-g", "!dist",
        "-g", "!out",
        "-g", "!build",
        "-g", "!.turbo",
        ".",
      ];
      const { stdout } = await execFileAsync(
        command,
        args,
        { cwd, timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, encoding: "utf8" },
      );
      return stdout.split(/\r?\n/u).filter(Boolean);
    } catch (error) {
      if (errorCode(error) === 1) {
        return errorOutput(error, "stdout").split(/\r?\n/u).filter(Boolean);
      }
      if (isMissingExecutable(error)) {
        continue;
      }
      throw error;
    }
  }
  return undefined;
}

function isMissingExecutable(error: unknown): boolean {
  return errorCode(error) === "ENOENT";
}

function errorCode(error: unknown): unknown {
  return typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
}

function errorOutput(error: unknown, key: "stdout" | "stderr"): string {
  if (typeof error !== "object" || error === null || !(key in error)) return "";
  const value = (error as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
}

function scoreAndFilter(
  paths: readonly string[],
  q: string,
  cwd: string,
  limit: number,
  kinds?: ReadonlyArray<WorkspaceSearchHit["kind"]>,
): WorkspaceSearchHit[] {
  const lower = q.toLowerCase();
  const ig = createWorkspaceIgnoreFilter(cwd);
  const hits: WorkspaceSearchHit[] = [];
  for (const abs of paths) {
    const normalized = resolve(cwd, abs).replace(/\\/g, "/");
    const rel = relative(cwd, normalized).replace(/\\/g, "/");
    if (!rel || rel.startsWith("..") || ig.ignores(rel)) continue;
    const fileName = rel.split("/").pop() ?? rel;
    const score = scoreMatch(fileName, rel, lower);
    if (score <= 0) continue;
    const kind: WorkspaceSearchHit["kind"] = abs.endsWith(sep) || rel.endsWith(sep) ? "folder" : isBinaryPath(rel) ? "file" : "file";
    if (kinds && !kinds.includes(kind)) continue;
    hits.push({
      kind,
      path: rel,
      absPath: normalized,
      preview: rel,
      score,
    });
  }
  hits.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
  return hits.slice(0, limit);
}

function scoreMatch(fileName: string, rel: string, lower: string): number {
  const fileNameLower = fileName.toLowerCase();
  const relLower = rel.toLowerCase();
  if (fileNameLower === lower) return 1000;
  if (fileNameLower.startsWith(lower)) return 500 + (lower.length / fileNameLower.length) * 100;
  if (fileNameLower.includes(lower)) return 200 + (lower.length / fileNameLower.length) * 50;
  if (relLower.includes(lower)) return 50 + (lower.length / relLower.length) * 20;
   
  if (isSubsequence(lower, fileNameLower)) return 10;
  return 0;
}

function isSubsequence(needle: string, hay: string): boolean {
  let i = 0;
  for (let j = 0; j < hay.length && i < needle.length; j++) {
    if (hay[j] === needle[i]) i++;
  }
  return i === needle.length;
}

async function listTopLevel(
  cwd: string,
  limit: number,
  start: number,
): Promise<{ hits: WorkspaceSearchHit[]; duration_ms: number; source: "walk" }> {
  const hits: WorkspaceSearchHit[] = [];
  const ig = createWorkspaceIgnoreFilter(cwd);
  try {
    const entries = (await readdir(cwd, { withFileTypes: true })) as unknown as ReadonlyArray<{ name: string; isDirectory(): boolean; isFile(): boolean }>;
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const probe = entry.isDirectory() ? `${entry.name}/` : entry.name;
      if (ig.ignores(probe)) continue;
      const abs = join(cwd, entry.name);
      hits.push({
        kind: entry.isDirectory() ? "folder" : "file",
        path: entry.name,
        absPath: abs,
        preview: entry.name,
        score: 100,
      });
      if (hits.length >= limit) break;
    }
  } catch {
     
  }
  return { hits, duration_ms: performance.now() - start, source: "walk" };
}

async function walkAndFilter(
  cwd: string,
  q: string,
  limit: number,
  timeoutMs: number,
  kinds?: ReadonlyArray<WorkspaceSearchHit["kind"]>,
): Promise<WorkspaceSearchHit[]> {
  const out: WorkspaceSearchHit[] = [];
  const ig = createWorkspaceIgnoreFilter(cwd);
  const deadline = Date.now() + timeoutMs;
  const lower = q.toLowerCase();
  const stack: string[] = [cwd];
  while (stack.length > 0 && out.length < limit && Date.now() < deadline) {
    const dir = stack.pop()!;
    let entries: ReadonlyArray<{ name: string; isDirectory(): boolean; isFile(): boolean }>;
    try {
      const raw = await readdir(dir, { withFileTypes: true });
      entries = raw as unknown as ReadonlyArray<{ name: string; isDirectory(): boolean; isFile(): boolean }>;
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (out.length >= limit) break;
      const abs = join(dir, entry.name);
      const rel = relative(cwd, abs).replace(/\\/g, "/");
      if (!rel || ig.ignores(entry.isDirectory() ? `${rel}/` : rel)) continue;
      if (entry.isDirectory()) {
        stack.push(abs);
        if (rel.toLowerCase().includes(lower) && (!kinds || kinds.includes("folder"))) {
          out.push({ kind: "folder", path: rel, absPath: abs, preview: rel, score: 50 });
        }
      } else if (entry.isFile()) {
        if (rel.toLowerCase().includes(lower) && (!kinds || kinds.includes("file"))) {
          out.push({ kind: "file", path: rel, absPath: abs, preview: rel, score: 25 });
        }
      }
    }
  }
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, limit);
}

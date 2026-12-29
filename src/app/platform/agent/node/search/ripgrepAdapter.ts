/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { extname, join, relative, resolve } from "node:path";
import { createInterface } from "node:readline";
import ignore, { type Ignore } from "ignore";
import { killProcessTree } from "../sandbox/processTree";
import { getAgentRuntimeConfig } from "../agent/agentRuntimeConfig";
import { isWithinRoot, loadWorkspaceIgnore, normalizeInputToolPath, resolveRealPath } from "../tools/fs/workspace/paths";
import type { GrepMatchLine } from "./types";

export const HARD_SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "out",
  "build",
  ".next",
  ".nuxt",
  ".turbo",
  ".cache",
  "coverage",
  "__pycache__",
  ".venv",
  "venv",
  "target",
  ".app",
  ".ninide",
  ".appTrash",
  ".app-worktrees",
  ".worktrees",
  "__snapshots__",
]);

export const SENSITIVE_PATH_RE =
  /(?:^|\/)(\.env(?:\.[^/]+)?|id_rsa|id_ed25519|.*\.(?:pem|key|p12|pfx|keystore))$/iu;

export const BINARY_EXT_RE =
  /\.(?:png|jpe?g|gif|webp|ico|bmp|svgz|pdf|zip|tar|gz|7z|rar|wasm|map|bin|so|dll|dylib|class|jar|exe|msi|node|sqlite|db|mp[34]|mov|avi|mkv|woff2?|ttf|otf|eot|lock)$/iu;

let cachedRgPath: string | null | undefined;

export function resolveBundledRipgrepPath(): string | null {
  if (cachedRgPath !== undefined) return cachedRgPath;
  try {
    const req = createRequire(import.meta.url);
    const mod = req("@vscode/ripgrep") as { rgPath?: string };
    const candidate = mod?.rgPath;
    if (typeof candidate === "string" && candidate.length > 0) {
      const unpacked = candidate.replace(/\.asar([\\/])/i, ".asar.unpacked$1");
      if (existsSync(unpacked)) {
        cachedRgPath = unpacked;
        return cachedRgPath;
      }
      if (existsSync(candidate)) {
        cachedRgPath = candidate;
        return cachedRgPath;
      }
    }
  } catch {
    // Fallback below
  }
  const devBin = join(
    process.cwd(),
    "node_modules",
    `@vscode/ripgrep-${process.platform}-${process.arch}`,
    "bin",
    process.platform === "win32" ? "rg.exe" : "rg",
  );
  if (existsSync(devBin)) {
    cachedRgPath = devBin;
    return cachedRgPath;
  }
  cachedRgPath = null;
  return null;
}

export function isSensitiveOrBinaryRelPath(relPath: string, shieldSensitive: boolean): boolean {
  const norm = relPath.replace(/\\/g, "/");
  if (BINARY_EXT_RE.test(norm)) return true;
  if (shieldSensitive && SENSITIVE_PATH_RE.test(norm)) return true;
  return false;
}

export function isValidUtf8Buffer(buf: Buffer): boolean {
  const decoded = buf.toString("utf8");
  return Buffer.from(decoded, "utf8").equals(buf);
}

/**
 * Loads nested ignore matchers along ancestor directories from root down to canonicalRel
 * so single-level discovery matches ripgrep's nested `.gitignore` / `.appignore` semantics.
 */
export async function loadIgnoreChainForRelDir(canonicalRootPath: string, canonicalRel: string): Promise<Ignore> {
  const combined = ignore();
  const rootIg = loadWorkspaceIgnore(canonicalRootPath);
  combined.add(rootIg);
  if (!canonicalRel) return combined;

  const cfg = getAgentRuntimeConfig();
  const ignoreNames = cfg.hierarchicalIgnore ? [".gitignore", ".cursorignore", ".appignore"] : [".gitignore", ".appignore"];
  const parts = canonicalRel.split("/").filter(Boolean);
  let curAbs = canonicalRootPath;
  let prefixRel = "";
  for (const part of parts) {
    curAbs = join(curAbs, part);
    prefixRel = prefixRel ? `${prefixRel}/${part}` : part;
    for (const fileName of ignoreNames) {
      const body = await readFile(join(curAbs, fileName), "utf8").catch(() => "");
      if (!body) continue;
      for (const rawLine of body.split(/\r?\n/u)) {
        const trimmed = rawLine.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        if (trimmed.startsWith("!")) {
          const inner = trimmed.slice(1).replace(/^\//u, "");
          combined.add(`!${prefixRel}/${inner}`);
        } else {
          const clean = trimmed.replace(/^\//u, "");
          combined.add(`${prefixRel}/${clean}`);
        }
      }
    }
  }
  return combined;
}

export interface RawDirectoryEntry {
  absPath: string;
  /** Exact raw Buffer path on POSIX when entry bytes are invalid UTF-8 (passed directly to fs APIs). */
  absPathLike: string | Buffer;
  relPath: string;
  rawNameB64: string | null;
  isDirectory: boolean;
  isFile: boolean;
  isSymbolicLink: boolean;
  isIgnored: boolean;
  isSensitiveOrBinary: boolean;
}

/**
 * Single-level raw-byte directory enumeration for the SQLite directory frontier owner.
 * Preserves raw POSIX bytes via rawNameB64 and Buffer absPathLike when entry names contain
 * invalid UTF-8 sequences so lossy replacement characters never corrupt subsequent fs calls.
 */
export async function enumerateSingleDirectoryRaw(input: {
  canonicalRootPath: string;
  canonicalDirPath: string;
  canonicalRel: string;
  includeIgnored?: boolean;
  shieldSensitive?: boolean;
}): Promise<RawDirectoryEntry[]> {
  const includeIgnored = Boolean(input.includeIgnored);
  const shieldSensitive = input.shieldSensitive ?? getAgentRuntimeConfig().autoShieldSensitiveFiles;
  const ig = includeIgnored ? null : await loadIgnoreChainForRelDir(input.canonicalRootPath, input.canonicalRel);
  const dirents = await readdir(input.canonicalDirPath, { encoding: "buffer", withFileTypes: true });
  const results: RawDirectoryEntry[] = [];
  const sepBuf = Buffer.from("/");

  for (const entry of dirents) {
    const rawBuf = Buffer.isBuffer(entry.name) ? entry.name : Buffer.from(String(entry.name), "utf8");
    const validUtf8 = isValidUtf8Buffer(rawBuf);
    const nameStr = rawBuf.toString("utf8");
    const rawNameB64 = validUtf8 ? null : rawBuf.toString("base64");
    const relPath = input.canonicalRel ? `${input.canonicalRel}/${nameStr}` : nameStr;
    const absPath = join(input.canonicalDirPath, nameStr);
    const absPathLike: string | Buffer =
      validUtf8 || process.platform === "win32"
        ? absPath
        : Buffer.concat([Buffer.from(input.canonicalDirPath, "utf8"), sepBuf, rawBuf]);

    const isDir = entry.isDirectory();
    const isFile = entry.isFile();
    const isSymlink = entry.isSymbolicLink();
    const hardSkipped = !includeIgnored && isDir && (HARD_SKIP_DIRS.has(nameStr) || nameStr === ".dev");
    const igMatch = Boolean(ig && (ig.ignores(isDir ? `${relPath}/` : relPath) || (isDir && ig.ignores(relPath))));
    const sensOrBin = isFile && isSensitiveOrBinaryRelPath(relPath, shieldSensitive);

    results.push({
      absPath,
      absPathLike,
      relPath,
      rawNameB64,
      isDirectory: isDir,
      isFile,
      isSymbolicLink: isSymlink,
      isIgnored: hardSkipped || igMatch,
      isSensitiveOrBinary: sensOrBin,
    });
  }
  return results;
}

/**
 * Streams `rg --files --null` using raw Buffer NUL-byte framing with stdout pause/resume
 * backpressure and zero arbitrary repository file-count or depth ceilings.
 */
export async function streamWorkspaceRelPathsRgNul(
  rootRaw: string,
  options: {
    includeIgnored?: boolean;
    maxDepth?: number;
    batchSize?: number;
    ignoreSymlinks?: boolean;
    timeoutMs?: number;
    signal?: AbortSignal;
    onBatch: (relPaths: string[]) => Promise<void> | void;
  },
): Promise<{ totalYielded: number; truncatedBySignal: boolean }> {
  const canonicalRoot = resolveRealPath(resolve(rootRaw));
  if (!existsSync(canonicalRoot)) return { totalYielded: 0, truncatedBySignal: false };
  const rgPath = resolveBundledRipgrepPath();
  if (!rgPath) {
    throw new Error("Bundled @vscode/ripgrep executable unavailable");
  }

  const runtimeCfg = getAgentRuntimeConfig();
  const shieldSensitive = runtimeCfg.autoShieldSensitiveFiles;
  const args = ["--no-config", "--files", "--null", "--hidden"];
  if (options.includeIgnored) args.push("--no-ignore");
  if (options.ignoreSymlinks ?? runtimeCfg.ignoreSymlinks) args.push("--no-follow");
  if (typeof options.maxDepth === "number" && options.maxDepth >= 1) {
    args.push("--max-depth", String(Math.floor(options.maxDepth)));
  }
  for (const dir of [...HARD_SKIP_DIRS, ".dev"]) {
    args.push("-g", `!${dir}/**`);
    args.push("-g", `!${dir}`);
  }
  args.push(".");

  const batchLimit = Math.max(16, Math.min(2048, options.batchSize ?? 256));

  return new Promise((resolvePromise, rejectPromise) => {
    if (options.signal?.aborted) {
      rejectPromise(new Error("Search aborted"));
      return;
    }

    const child = spawn(rgPath, args, {
      cwd: canonicalRoot,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });

    let remainder: Buffer<ArrayBufferLike> = Buffer.alloc(0);
    let pending: string[] = [];
    let totalYielded = 0;
    let stderr = "";
    let flushing: Promise<void> = Promise.resolve();
    let settled = false;

    const killChild = () => {
      if (child.pid) {
        killProcessTree(child.pid, "SIGKILL");
      } else if (!child.killed) {
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
      }
    };

    const timer =
      typeof options.timeoutMs === "number" && options.timeoutMs > 0
        ? setTimeout(() => killChild(), options.timeoutMs)
        : null;
    timer?.unref?.();

    const onAbort = () => killChild();
    options.signal?.addEventListener("abort", onAbort, { once: true });

    const flushPending = async (force: boolean) => {
      if (pending.length === 0) return;
      if (!force && pending.length < batchLimit) return;
      const chunk = pending;
      pending = [];
      totalYielded += chunk.length;
      await options.onBatch(chunk);
    };

    child.stderr?.on("data", (d) => {
      stderr += String(d);
    });

    child.stdout?.on("data", (chunk: Buffer) => {
      const combined = remainder.length > 0 ? Buffer.concat([remainder, chunk]) : chunk;
      let start = 0;
      let idx = combined.indexOf(0, start);
      while (idx !== -1) {
        const entryBuf = combined.subarray(start, idx);
        if (entryBuf.length > 0 && isValidUtf8Buffer(entryBuf)) {
          const norm = entryBuf.toString("utf8").replace(/\\/g, "/").replace(/^\.\//, "");
          if (norm && !isSensitiveOrBinaryRelPath(norm, shieldSensitive)) {
            pending.push(norm);
          }
        }
        start = idx + 1;
        idx = combined.indexOf(0, start);
      }
      remainder = start < combined.length ? Buffer.from(combined.subarray(start)) : Buffer.alloc(0);

      if (pending.length >= batchLimit) {
        child.stdout?.pause();
        flushing = flushing
          .then(() => flushPending(true))
          .finally(() => {
            if (!settled) child.stdout?.resume();
          });
      }
    });

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
    };

    child.on("error", (err) => {
      settled = true;
      cleanup();
      rejectPromise(err);
    });

    child.on("close", (code) => {
      void flushing.then(
        async () => {
          if (remainder.length > 0 && isValidUtf8Buffer(remainder)) {
            const tail = remainder.toString("utf8").replace(/\\/g, "/").replace(/^\.\//, "");
            if (tail && !isSensitiveOrBinaryRelPath(tail, shieldSensitive)) {
              pending.push(tail);
            }
          }
          await flushPending(true);
          settled = true;
          cleanup();
          if (options.signal?.aborted) {
            rejectPromise(new Error("Search aborted"));
            return;
          }
          if (code !== null && code > 1 && stderr.trim()) {
            rejectPromise(new Error(`ripgrep enumeration error (${code}): ${stderr.trim()}`));
            return;
          }
          resolvePromise({ totalYielded, truncatedBySignal: false });
        },
        (err) => {
          settled = true;
          cleanup();
          rejectPromise(err);
        },
      );
    });
  });
}

/**
 * Convenience bounded or unbounded relative-path collector backed by NUL-delimited streaming
 * with fallback to non-capped iterative BFS if ripgrep binary is unavailable.
 */
export async function listWorkspaceRelPathsRg(
  rootRaw: string,
  options: {
    includeIgnored?: boolean;
    maxFiles?: number;
    timeoutMs?: number;
    ignoreSymlinks?: boolean;
    signal?: AbortSignal;
  } = {},
): Promise<{ files: string[]; source: "rg" | "walk" }> {
  const canonicalRoot = resolveRealPath(resolve(rootRaw));
  if (!existsSync(canonicalRoot)) return { files: [], source: "walk" };
  const cap = typeof options.maxFiles === "number" && options.maxFiles > 0 ? Math.floor(options.maxFiles) : null;
  const files: string[] = [];

  if (resolveBundledRipgrepPath() && !options.signal?.aborted) {
    try {
      const localAbort = new AbortController();
      const onParentAbort = () => localAbort.abort();
      options.signal?.addEventListener("abort", onParentAbort, { once: true });
      try {
        await streamWorkspaceRelPathsRgNul(canonicalRoot, {
          includeIgnored: options.includeIgnored,
          ignoreSymlinks: options.ignoreSymlinks,
          timeoutMs: options.timeoutMs ?? 60_000,
          signal: localAbort.signal,
          onBatch: (batch) => {
            for (const rel of batch) {
              files.push(rel);
              if (cap !== null && files.length >= cap) {
                localAbort.abort();
                break;
              }
            }
          },
        });
        return { files, source: "rg" };
      } catch (err) {
        if (cap !== null && files.length >= cap && !options.signal?.aborted) {
          return { files: files.slice(0, cap), source: "rg" };
        }
        throw err;
      } finally {
        options.signal?.removeEventListener("abort", onParentAbort);
      }
    } catch {
      if (options.signal?.aborted) return { files, source: "rg" };
      files.length = 0;
    }
  }

  // Fallback canonical-confined iterative walker (no arbitrary depth cutoff)
  const visitedDirs = new Set<string>([canonicalRoot]);
  const queue: Array<{ abs: string; rel: string }> = [{ abs: canonicalRoot, rel: "" }];
  let head = 0;
  while (head < queue.length) {
    if (options.signal?.aborted || (cap !== null && files.length >= cap)) break;
    const item = queue[head++]!;
    const entries = await enumerateSingleDirectoryRaw({
      canonicalRootPath: canonicalRoot,
      canonicalDirPath: item.abs,
      canonicalRel: item.rel,
      includeIgnored: options.includeIgnored,
    }).catch(() => []);

    for (const entry of entries) {
      if (cap !== null && files.length >= cap) break;
      if (entry.isIgnored) continue;
      if (entry.isSymbolicLink && (options.ignoreSymlinks ?? getAgentRuntimeConfig().ignoreSymlinks)) continue;
      if (entry.isDirectory) {
        const realTarget = resolveRealPath(entry.absPath);
        if (!isWithinRoot(canonicalRoot, realTarget) || visitedDirs.has(realTarget)) continue;
        visitedDirs.add(realTarget);
        queue.push({ abs: realTarget, rel: entry.relPath });
      } else if (entry.isFile && !entry.isSensitiveOrBinary) {
        files.push(entry.relPath);
      }
    }
  }
  return { files, source: "walk" };
}

function decodeRgField(data: { text?: string; bytes?: string } | undefined): string {
  if (!data) return "";
  if (typeof data.text === "string") return data.text;
  if (typeof data.bytes === "string") return Buffer.from(data.bytes, "base64").toString("utf8");
  return "";
}

export async function runRipgrepContentSearch(
  rootRaw: string,
  options: {
    pattern: string;
    literal?: boolean;
    ignoreCase?: boolean;
    glob?: string;
    subPath?: string;
    allowOutsideRoot?: boolean;
    contextLines?: number;
    maxMatches?: number;
    candidateRelPaths?: readonly string[];
    signal?: AbortSignal;
  },
): Promise<{ matches: GrepMatchLine[]; truncated: boolean }> {
  const root = resolveRealPath(resolve(normalizeInputToolPath(rootRaw)));
  const rgPath = resolveBundledRipgrepPath();
  if (!rgPath) {
    return { matches: [], truncated: false };
  }
  const normalizedSubPath = options.subPath?.trim() ? normalizeInputToolPath(options.subPath.trim()) : "";
  const searchTargetRoot = normalizedSubPath ? resolve(root, normalizedSubPath) : root;
  if (options.allowOutsideRoot !== true && !isWithinRoot(root, searchTargetRoot)) {
    throw new Error(`Search path escapes workspace root: ${options.subPath}`);
  }
  const st = await stat(searchTargetRoot).catch(() => null);
  if (!st) return { matches: [], truncated: false };

  const runtimeCfg = getAgentRuntimeConfig();
  const maxMatches = Math.max(1, Math.min(1000, options.maxMatches ?? 100));
  const args = ["--no-config", "--json", "--line-number", "--color=never", "--hidden"];
  if (options.ignoreCase) args.push("--ignore-case");
  if (options.literal) args.push("--fixed-strings");
  if (options.glob) {
    args.push("--glob", options.glob.replace(/^(!?)(?:\.\/)+/, "$1"));
  }
  if (!options.candidateRelPaths) {
    for (const dir of [...HARD_SKIP_DIRS, ".dev"]) {
      args.push("--glob", `!${dir}/**`);
    }
  }
  if (options.contextLines && options.contextLines > 0) {
    args.push("--context", String(Math.min(10, Math.floor(options.contextLines))));
  }
  args.push("--", options.pattern);

  if (options.candidateRelPaths && options.candidateRelPaths.length > 0) {
    for (const rel of options.candidateRelPaths) {
      args.push(rel.replace(/\\/g, "/"));
    }
  } else {
    args.push(st.isDirectory() ? "." : searchTargetRoot);
  }

  return new Promise((resolvePromise, rejectPromise) => {
    if (options.signal?.aborted) {
      rejectPromise(new Error("Search aborted"));
      return;
    }
    const spawnCwd = options.candidateRelPaths ? root : st.isDirectory() ? searchTargetRoot : root;
    const child = spawn(rgPath, args, {
      cwd: spawnCwd,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });

    const matches: GrepMatchLine[] = [];
    let matchCount = 0;
    let truncated = false;
    let stderr = "";
    const rl = createInterface({ input: child.stdout });

    const stop = () => {
      if (child.pid) killProcessTree(child.pid, "SIGKILL");
      else if (!child.killed) {
        try {
          child.kill();
        } catch {
          // Ignore
        }
      }
    };

    const onAbort = () => stop();
    options.signal?.addEventListener("abort", onAbort, { once: true });

    child.stderr?.on("data", (d) => {
      stderr += String(d);
    });

    rl.on("line", (line) => {
      if (!line.trim()) return;
      let ev: {
        type?: string;
        data?: {
          path?: { text?: string; bytes?: string };
          line_number?: number;
          lines?: { text?: string; bytes?: string };
          submatches?: Array<{ start?: number; end?: number }>;
        };
      };
      try {
        ev = JSON.parse(line);
      } catch {
        return;
      }
      if (ev.type !== "match" && ev.type !== "context") return;
      const rawPath = decodeRgField(ev.data?.path);
      const absFile = resolve(spawnCwd, rawPath);
      if (options.allowOutsideRoot !== true && !isWithinRoot(root, absFile)) return;
      const withinRoot = isWithinRoot(root, absFile);
      const rel = withinRoot
        ? relative(root, absFile).replace(/\\/g, "/")
        : absFile.replace(/\\/g, "/");
      if (
        (withinRoot && rel.startsWith("..")) ||
        isSensitiveOrBinaryRelPath(rel, runtimeCfg.autoShieldSensitiveFiles)
      ) {
        return;
      }
      const lineNum = Number(ev.data?.line_number ?? 1);
      const text = decodeRgField(ev.data?.lines).replace(/\r?\n?$/, "");

      if (ev.type === "match") {
        if (matchCount >= maxMatches) {
          truncated = true;
          stop();
          return;
        }
        matchCount += 1;
        const firstSub = ev.data?.submatches?.[0];
        matches.push({
          file: rel,
          line: lineNum,
          text: extractMatchCenteredSnippet(
            text,
            typeof firstSub?.start === "number" ? firstSub.start : 0,
            typeof firstSub?.end === "number" ? firstSub.end : 0,
            500,
            true,
          ),
          isContext: false,
        });
      } else if (matches.length < maxMatches * 4) {
        matches.push({
          file: rel,
          line: lineNum,
          text: text.length > 500 ? `${text.slice(0, 200)}... [truncated long line]` : text,
          isContext: true,
        });
      }
    });

    const cleanup = () => {
      rl.close();
      options.signal?.removeEventListener("abort", onAbort);
    };

    child.on("error", (err) => {
      cleanup();
      rejectPromise(err);
    });

    child.on("close", (code) => {
      cleanup();
      if (options.signal?.aborted) {
        rejectPromise(new Error("Search aborted"));
        return;
      }
      if (code === 2 && matches.length === 0 && stderr.trim()) {
        rejectPromise(new Error(`ripgrep error: ${stderr.trim()}`));
        return;
      }
      resolvePromise({ matches, truncated });
    });
  });
}

export function getExtensionLower(filePath: string): string {
  return extname(filePath).toLowerCase();
}

/**
 * Formats a match line cleanly around the matched span so long minified files
 * surface actual code context instead of opaque column-0 headers.
 */
export function extractMatchCenteredSnippet(
  lineText: string,
  matchStart: number,
  matchEnd: number,
  maxLen = 500,
  isUtf8ByteOffsets = false,
): string {
  if (lineText.length <= maxLen) return lineText;

  let charStart = Math.max(0, matchStart);
  let charEnd = Math.max(charStart, matchEnd);
  if (isUtf8ByteOffsets && Buffer.byteLength(lineText, "utf8") !== lineText.length) {
    const buf = Buffer.from(lineText, "utf8");
    charStart = buf.subarray(0, Math.min(buf.length, charStart)).toString("utf8").length;
    charEnd = buf.subarray(0, Math.min(buf.length, charEnd)).toString("utf8").length;
  } else {
    charStart = Math.min(lineText.length, charStart);
    charEnd = Math.min(lineText.length, charEnd);
  }

  const beforeRadius = 140;
  const sliceStart = Math.max(0, charStart - beforeRadius);
  const prefix = sliceStart > 0 ? `...[col ${charStart}] ` : "";
  const budget = Math.max(80, maxLen - prefix.length - 3);
  const sliceEnd = Math.min(lineText.length, Math.max(charEnd + 160, sliceStart + budget));
  const cappedEnd = Math.min(sliceEnd, sliceStart + budget);
  const suffix = cappedEnd < lineText.length ? "..." : "";
  return `${prefix}${lineText.slice(sliceStart, cappedEnd)}${suffix}`;
}

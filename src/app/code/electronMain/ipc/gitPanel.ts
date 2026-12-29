/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from "node:child_process";
import { readFile, realpath, stat, unlink } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { promisify } from "node:util";
import { LRUCache } from "lru-cache";

import { wrapIpcHandler } from "./wrap";
import { recordValue, requiredString, optionalFiniteInteger, optionalString } from "./validation";
import { gitRemoteWebUrl } from "./gitRemoteUrl";
import { getNativeIndexer } from "../../../platform/agent/node/context/nativeIndexer";

const execFileAsync = promisify(execFile);

const GIT_TIMEOUT_MS = 15_000;
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
const DEFAULT_LOG_LIMIT = 20;
const MAX_LOG_LIMIT = 100;
const MAX_COMMIT_MESSAGE = 2_000;
const MAX_PATHS = 200;

export interface GitStatusEntry {
   
  x: string;
  y: string;
  path: string;
   
  origPath?: string;
}

export interface GitStatusResult {
  isRepo: boolean;
  branch: string;
  entries: GitStatusEntry[];
}

export interface GitLogEntry {
  hash: string;
  shortHash: string;
  subject: string;
  author: string;
  date: string;
}

export interface GitExecDeps {
  run: (cwd: string, args: string[]) => Promise<{ stdout: string }>;
}

function defaultDeps(): GitExecDeps {
  return {
    run: async (cwd, args) => {
      const { stdout } = await execFileAsync("git", args, {
        cwd,
        timeout: GIT_TIMEOUT_MS,
        maxBuffer: MAX_OUTPUT_BYTES,
        windowsHide: true,
      });
      return { stdout };
    },
  };
}

export function parseStatusPorcelain(stdout: string): GitStatusResult {
  const lines = stdout.split("\n").filter((line) => line.length > 0);
  let branch = "";
  const entries: GitStatusEntry[] = [];
  for (const line of lines) {
    if (line.startsWith("## ")) {
       
      branch = line.slice(3).split("...")[0].replace(/^No commits yet on /, "").trim();
      continue;
    }
    if (line.length < 4) continue;
    const x = line[0];
    const y = line[1];
    if (x === "?" && y === "?") {
      entries.push({ x, y, path: line.slice(3) });
      continue;
    }
    const pathPart = line.slice(3);
    const arrow = pathPart.indexOf(" -> ");
    if (arrow >= 0) {
      entries.push({ x, y, path: pathPart.slice(0, arrow), origPath: pathPart.slice(arrow + 4) });
    } else {
      entries.push({ x, y, path: pathPart });
    }
  }
  return { isRepo: true, branch, entries };
}

export function parseLog(stdout: string): GitLogEntry[] {
  const entries: GitLogEntry[] = [];
  for (const record of stdout.split("\x1e")) {
    const trimmed = record.replace(/^\n/, "");
    if (!trimmed.trim()) continue;
    const [hash, shortHash, subject, author, date] = trimmed.split("\x1f");
    if (!hash || !shortHash) continue;
    entries.push({
      hash,
      shortHash,
      subject: subject ?? "",
      author: author ?? "",
      date: date ?? "",
    });
  }
  return entries;
}

export function rootPathspec(raw: string): string {
  if (typeof raw !== "string" || raw.length === 0) {
    throw new Error("git: empty pathspec");
  }
  if (raw.startsWith(":")) {
    throw new Error(`git: magic pathspec is not allowed: ${raw}`);
  }
  if (isAbsolute(raw) || /^[A-Za-z]:[\\/]/.test(raw)) {
    throw new Error(`git: path must be relative to the repository root: ${raw}`);
  }
  const normalized = raw.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!normalized || normalized.split("/").some((part) => part === ".." || part === "")) {
    throw new Error(`git: path escapes the repository: ${raw}`);
  }
  return `:/${normalized}`;
}

function assertCwd(cwd: string): void {
  if (typeof cwd !== "string" || !isAbsolute(cwd)) {
    throw new Error("git: cwd must be an absolute path");
  }
}

function isNotFoundRepoError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /not a git repository/i.test(message);
}

export function createGitService(options: {
  deps?: GitExecDeps;
  isTrustedCwd: (cwd: string) => Promise<boolean>;
  getTrustedRoot: () => string | null;
}) {
  const deps = options.deps ?? defaultDeps();
  const useNativeStatusFastPath = !options.deps;
  const repoRootCache = new LRUCache<string, { root: string | null }>({
    max: 64,
    ttl: 10_000,
  });

  async function run(cwd: string, args: string[]): Promise<string> {
    const { stdout } = await deps.run(cwd, args);
    return stdout;
  }

  function normPath(p: string): string {
    const resolved = resolve(p);
    return process.platform === "win32" ? resolved.toLowerCase() : resolved;
  }

  async function assertTrusted(cwd: string): Promise<void> {
    assertCwd(cwd);
    const root = options.getTrustedRoot();
    let contained = false;
    if (root) {
      const realRoot = await realpath(root).catch(() => resolve(root));
      const realCwd = await realpath(cwd).catch(() => resolve(cwd));
      const rel = relative(normPath(realRoot), normPath(realCwd));
      contained = !rel.startsWith("..") && !isAbsolute(rel);
    }
    if (!contained && !(await options.isTrustedCwd(cwd))) {
      throw new Error(`git: cwd is not a trusted workspace (grant folder trust first): ${cwd}`);
    }
  }

  async function readStatus(cwd: string): Promise<GitStatusResult> {
    const cacheKey = normPath(cwd);
    if (repoRootCache.get(cacheKey)?.root === null) {
      return { isRepo: false, branch: "", entries: [] };
    }
    if (useNativeStatusFastPath) {
      const native = getNativeIndexer();
      if (native) {
        try {
          const summary = await native.gitStatusSummary(cwd);
          if (!summary.dirty && summary.totalChanged === 0) {
            return { isRepo: true, branch: summary.branch, entries: [] };
          }
        } catch (nativeErr) {
          if (/could not find a git repository|not a git repository/i.test(String(nativeErr))) {
            repoRootCache.set(cacheKey, { root: null });
            return { isRepo: false, branch: "", entries: [] };
          }
          // Fall back to git CLI for edge cases (submodules, worktrees, older gix formats).
        }
      }
    }
    try {
      const stdout = await run(cwd, ["status", "--porcelain=v1", "-b"]);
      return parseStatusPorcelain(stdout);
    } catch (error) {
      if (isNotFoundRepoError(error)) {
        repoRootCache.set(cacheKey, { root: null });
        return { isRepo: false, branch: "", entries: [] };
      }
      throw error;
    }
  }

  async function status(cwd: string): Promise<GitStatusResult> {
    await assertTrusted(cwd);
    return readStatus(cwd);
  }

  async function repoRoot(cwd: string): Promise<string> {
    const cacheKey = normPath(cwd);
    const cachedEntry = repoRootCache.get(cacheKey);
    if (cachedEntry !== undefined) {
      if (cachedEntry.root === null) {
        throw new Error("not a git repository");
      }
      return cachedEntry.root;
    }
    try {
      const stdout = await run(cwd, ["rev-parse", "--show-toplevel"]);
      const root = stdout.trim() || cwd;
      repoRootCache.set(cacheKey, { root });
      return root;
    } catch (error) {
      if (isNotFoundRepoError(error)) {
        repoRootCache.set(cacheKey, { root: null });
      }
      throw error;
    }
  }

  async function untrackedDiff(cwd: string, rawPath: string): Promise<string> {
    const root = await repoRoot(cwd);
    const absolute = resolve(root, rawPath);
    let content = "";
    try {
      const info = await stat(absolute, { throwIfNoEntry: false });
      if (!info?.isFile()) return "";
      content = await readFile(absolute, "utf8");
    } catch {
      return "";
    }
    const lines = content.split("\n");
    const header = [
      `--- /dev/null`,
      `+++ b/${rawPath}`,
      `@@ -0,0 +1,${lines.length} @@`,
    ];
    return `${header.concat(lines.map((line) => `+${line}`)).join("\n")}\n`;
  }

  async function diff(cwd: string, rawPath: string, staged: boolean, commitHash?: string): Promise<string> {
    await assertTrusted(cwd);
    if (commitHash) {
      if (!/^[a-fA-F0-9]{4,40}$/.test(commitHash)) {
        throw new Error("git: invalid commit hash");
      }
      return run(cwd, ["show", "--no-color", "--stat", "--patch", commitHash]);
    }
    const pathspec = rootPathspec(rawPath);
     
    const st = await readStatus(cwd);
    const match = st.entries.find((e) => e.path === rawPath);
    if (match && match.x === "?" && match.y === "?") {
      return untrackedDiff(cwd, rawPath);
    }
    const args = staged
      ? ["diff", "--no-color", "--cached", "--", pathspec]
      : ["diff", "--no-color", "--", pathspec];
    return run(cwd, args);
  }

  async function log(cwd: string, limit: number): Promise<GitLogEntry[]> {
    await assertTrusted(cwd);
    const capped = Math.max(1, Math.min(limit, MAX_LOG_LIMIT));
    const stdout = await run(cwd, [
      "log",
      `-n`,
      String(capped),
      "--pretty=format:%H%x1f%h%x1f%s%x1f%an%x1f%aI%x1e",
    ]);
    return parseLog(stdout);
  }

  async function stage(cwd: string, rawPaths: string[], unstage: boolean): Promise<void> {
    await assertTrusted(cwd);
    const paths = rawPaths.map((p) => rootPathspec(p));
    if (paths.length === 0) return;
    if (unstage) {
      try {
        await run(cwd, ["reset", "-q", "HEAD", "--", ...paths]);
      } catch (error) {

        if (!/ambiguous argument 'HEAD'|unknown revision or path not in the working tree/i.test(
          error instanceof Error ? error.message : String(error),
        )) {
          throw error;
        }
        await run(cwd, ["rm", "--cached", "-q", "--", ...paths]);
      }
    } else {
       
      await run(cwd, ["add", "--", ...paths]);
    }
  }

  async function commit(cwd: string, message: string, rawPaths?: string[]): Promise<{ hash: string }> {
    await assertTrusted(cwd);
    const trimmed = message.trim();
    if (!trimmed) throw new Error("git: commit message is required");
    if (trimmed.length > MAX_COMMIT_MESSAGE) {
      throw new Error(`git: commit message too long (max ${MAX_COMMIT_MESSAGE})`);
    }
    if (rawPaths && rawPaths.length > 0) {
      if (rawPaths.length > MAX_PATHS) {
        throw new Error(`git: too many paths (max ${MAX_PATHS})`);
      }
      const paths = rawPaths.map((p) => rootPathspec(p));
      await run(cwd, ["add", "--", ...paths]);
    }
    await run(cwd, ["commit", "-m", trimmed]);
    const head = await run(cwd, ["rev-parse", "--short", "HEAD"]);
    return { hash: head.trim() };
  }

  async function branches(cwd: string): Promise<{ current: string; branches: string[] }> {
    await assertTrusted(cwd);
    const stdout = await run(cwd, ["branch", "--format=%(refname:short)\t%(HEAD)"]);
    let current = "";
    const list: string[] = [];
    for (const line of stdout.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const [name, headMark] = line.split("\t");
      const trimmed = (name ?? "").trim();
      if (!trimmed) continue;
      list.push(trimmed);
      if (headMark?.trim() === "*") current = trimmed;
    }
    return { current, branches: list };
  }

  async function checkout(cwd: string, branch: string, create = false): Promise<{ branch: string }> {
    await assertTrusted(cwd);
    const trimmed = branch.trim();
    if (!trimmed || trimmed.startsWith("-") || /[\s~^:?*[\]\\]/.test(trimmed)) {
      throw new Error(`git: invalid branch name: ${branch}`);
    }
    const args = create ? ["checkout", "-b", trimmed] : ["checkout", trimmed];
    await run(cwd, args);
    return { branch: trimmed };
  }

  async function discard(cwd: string, rawPaths: string[]): Promise<void> {
    await assertTrusted(cwd);
    if (rawPaths.length === 0) return;
    const st = await readStatus(cwd);
    const root = await repoRoot(cwd);
    const untrackedSet = new Set(
      st.entries.filter((e) => e.x === "?" && e.y === "?").map((e) => e.path),
    );
    const trackedToRestore: string[] = [];
    for (const raw of rawPaths) {
      if (untrackedSet.has(raw)) {
        const target = resolve(root, raw);
        const rel = relative(root, target);
        if (!rel.startsWith("..") && !isAbsolute(rel)) {
          await unlink(target).catch(() => undefined);
        }
      } else {
        trackedToRestore.push(rootPathspec(raw));
      }
    }
    if (trackedToRestore.length > 0) {
      await run(cwd, ["checkout", "--", ...trackedToRestore]);
    }
  }

  async function worktrees(cwd: string): Promise<Array<{ path: string; head: string; branch: string; isMain: boolean }>> {
    await assertTrusted(cwd);
    let root: string;
    try {
      root = await repoRoot(cwd);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/not a git repository/i.test(msg)) return [];
      throw err;
    }
    const stdout = await run(cwd, ["worktree", "list", "--porcelain"]);
    const blocks = stdout.split(/\r?\n\r?\n/);
    const out: Array<{ path: string; head: string; branch: string; isMain: boolean }> = [];
    for (const block of blocks) {
      const lines = block.split(/\r?\n/);
      let wtPath = "";
      let head = "";
      let branch = "";
      for (const l of lines) {
        if (l.startsWith("worktree ")) wtPath = l.slice(9).trim();
        else if (l.startsWith("HEAD ")) head = l.slice(5).trim().slice(0, 7);
        else if (l.startsWith("branch ")) branch = l.slice(7).replace("refs/heads/", "").trim();
      }
      if (wtPath) {
        out.push({
          path: wtPath,
          head,
          branch: branch || "detached",
          isMain: resolve(wtPath).toLowerCase() === resolve(root).toLowerCase(),
        });
      }
    }
    return out;
  }

  async function addWorktree(cwd: string, name: string, branch?: string): Promise<{ path: string; branch: string }> {
    await assertTrusted(cwd);
    const cleanName = name.trim().replace(/[^a-zA-Z0-9._-]/g, "-");
    if (!cleanName) throw new Error("git: worktree name is required");
    const root = await repoRoot(cwd);
    const targetPath = join(root, ".app-worktrees", cleanName);
    const branchName = (branch?.trim() || `agent/${cleanName}`).replace(/[^a-zA-Z0-9/_.-]/g, "-");
    if (branchName.startsWith("-")) throw new Error("git: invalid branch name");
    try {
      await run(cwd, ["worktree", "add", "-b", branchName, targetPath]);
    } catch {
      await run(cwd, ["worktree", "add", targetPath, branchName]);
    }
    return { path: targetPath, branch: branchName };
  }

  async function removeWorktree(cwd: string, worktreePath: string): Promise<void> {
    await assertTrusted(cwd);
    const trimmed = worktreePath.trim();
    if (!trimmed || trimmed.startsWith("-")) {
      throw new Error("git: invalid worktree path");
    }
    const root = await repoRoot(cwd);
    const worktreesRoot = await realpath(join(root, ".app-worktrees")).catch(() => resolve(root, ".app-worktrees"));
    const target = await realpath(resolve(root, trimmed)).catch(() => resolve(root, trimmed));
    const rel = relative(normPath(worktreesRoot), normPath(target));
    if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
      throw new Error("git: worktree removal is restricted to managed .app-worktrees entries");
    }
    await run(cwd, ["worktree", "remove", "--force", "--", target]);
  }

  async function generateCommitMessage(cwd: string): Promise<{ message: string }> {
    await assertTrusted(cwd);
    const st = await readStatus(cwd);
    if (!st.isRepo || st.entries.length === 0) {
      return { message: "chore: update workspace" };
    }
    const stagedFiles = st.entries.filter((e) => e.x !== " " && e.x !== "?");
    const targetEntries = stagedFiles.length > 0 ? stagedFiles : st.entries;
    const paths = targetEntries.map((e) => e.path);
    const areas = new Set(
      paths.map((p) => {
        const parts = p.split(/[\\/]/);
        return parts.length > 1 ? parts[0] : "root";
      }),
    );
    const scope = areas.size === 1 ? Array.from(areas)[0] : "workspace";
    const added = targetEntries.filter((e) => e.x === "A" || e.x === "?").length;
    const deleted = targetEntries.filter((e) => e.x === "D" || e.y === "D").length;
    const prefix = added === targetEntries.length ? "feat" : deleted > 0 && added === 0 ? "refactor" : "chore";
    const summaryNames = paths.slice(0, 3).map((p) => p.split(/[\\/]/).pop()).join(", ");
    const suffix = paths.length > 3 ? ` (+${paths.length - 3} more)` : "";
    return { message: `${prefix}(${scope}): update ${summaryNames}${suffix}` };
  }

  return {
    assertTrusted,
    status,
    diff,
    log,
    stage,
    commit,
    branches,
    checkout,
    discard,
    worktrees,
    addWorktree,
    removeWorktree,
    generateCommitMessage,
  };
}

export type GitService = ReturnType<typeof createGitService>;

export function registerGitPanelIpc(options: {
  getTrustedRoot: () => string | null;
  isTrustedCwd: (cwd: string) => Promise<boolean>;
}): void {
  const git = createGitService(options);

  wrapIpcHandler("git:status", async (_e, args: unknown) => {
    const input = recordValue(args ?? {}, "git:status payload");
    const cwd = requiredString(input.cwd, "cwd");
    return git.status(cwd);
  });

  wrapIpcHandler("git:diff", async (_e, args: unknown) => {
    const input = recordValue(args ?? {}, "git:diff payload");
    const cwd = requiredString(input.cwd, "cwd");
    const commitHash = optionalString(input.commitHash, "commitHash");
    if (commitHash) {
      return { path: commitHash, patch: await git.diff(cwd, "", false, commitHash) };
    }
    const path = requiredString(input.path, "path");
    const staged = input.staged === true;
    return { path, patch: await git.diff(cwd, path, staged) };
  });

  wrapIpcHandler("git:log", async (_e, args: unknown) => {
    const input = recordValue(args ?? {}, "git:log payload");
    const cwd = requiredString(input.cwd, "cwd");
    const limit = optionalFiniteInteger(input.limit, "limit", DEFAULT_LOG_LIMIT, 1, MAX_LOG_LIMIT);
    return { commits: await git.log(cwd, limit) };
  });

  wrapIpcHandler("git:stage", async (_e, args: unknown) => {
    const input = recordValue(args ?? {}, "git:stage payload");
    const cwd = requiredString(input.cwd, "cwd");
    const rawPaths = input.paths;
    if (!Array.isArray(rawPaths) || rawPaths.length === 0) {
      throw new Error("git: paths is required");
    }
    if (rawPaths.length > MAX_PATHS) {
      throw new Error(`git: too many paths (max ${MAX_PATHS})`);
    }
    const paths = rawPaths.map((p) => requiredString(p, "paths[]"));
    const unstage = input.unstage === true;
    await git.stage(cwd, paths, unstage);
    return { ok: true };
  });

  wrapIpcHandler("git:commit", async (_e, args: unknown) => {
    const input = recordValue(args ?? {}, "git:commit payload");
    const cwd = requiredString(input.cwd, "cwd");
    const message = requiredString(input.message, "message");
    const rawPaths = Array.isArray(input.paths)
      ? input.paths.map((p) => requiredString(p, "paths[]"))
      : undefined;
    return git.commit(cwd, message, rawPaths);
  });

  wrapIpcHandler("git:branches", async (_e, args: unknown) => {
    const input = recordValue(args ?? {}, "git:branches payload");
    return git.branches(requiredString(input.cwd, "cwd"));
  });

  wrapIpcHandler("git:checkout", async (_e, args: unknown) => {
    const input = recordValue(args ?? {}, "git:checkout payload");
    return git.checkout(
      requiredString(input.cwd, "cwd"),
      requiredString(input.branch, "branch"),
      input.create === true,
    );
  });

  wrapIpcHandler("git:discard", async (_e, args: unknown) => {
    const input = recordValue(args ?? {}, "git:discard payload");
    const cwd = requiredString(input.cwd, "cwd");
    const rawPaths = input.paths;
    if (!Array.isArray(rawPaths) || rawPaths.length === 0) {
      throw new Error("git: paths is required");
    }
    await git.discard(cwd, rawPaths.map((p) => requiredString(p, "paths[]")));
    return { ok: true };
  });

  wrapIpcHandler("git:worktrees", async (_e, args: unknown) => {
    const input = recordValue(args ?? {}, "git:worktrees payload");
    return { worktrees: await git.worktrees(requiredString(input.cwd, "cwd")) };
  });

  wrapIpcHandler("git:worktree-add", async (_e, args: unknown) => {
    const input = recordValue(args ?? {}, "git:worktree-add payload");
    return git.addWorktree(
      requiredString(input.cwd, "cwd"),
      requiredString(input.name, "name"),
      typeof input.branch === "string" ? input.branch : undefined,
    );
  });

  wrapIpcHandler("git:worktree-remove", async (_e, args: unknown) => {
    const input = recordValue(args ?? {}, "git:worktree-remove payload");
    await git.removeWorktree(
      requiredString(input.cwd, "cwd"),
      requiredString(input.path, "path"),
    );
    return { ok: true };
  });

  wrapIpcHandler("git:generate-commit-msg", async (_e, args: unknown) => {
    const input = recordValue(args ?? {}, "git:generate-commit-msg payload");
    return git.generateCommitMessage(requiredString(input.cwd, "cwd"));
  });

  wrapIpcHandler("git:origin-info", async (_e, args?: unknown) => {
    const input = args && typeof args === "object" ? (args as Record<string, unknown>) : {};
    const cwd = typeof input.cwd === "string" && input.cwd.trim() ? input.cwd.trim() : options.getTrustedRoot();
    if (!cwd) return { hasRemote: false, remoteUrl: null, webUrl: null };
    try {
      await git.assertTrusted(cwd);
      const { stdout } = await defaultDeps().run(cwd, ["remote", "get-url", "origin"]);
      const remoteUrl = stdout.trim();
      if (!remoteUrl) return { hasRemote: false, remoteUrl: null, webUrl: null };
      const webUrl = gitRemoteWebUrl(remoteUrl);
      return { hasRemote: true, remoteUrl, webUrl };
    } catch {
      return { hasRemote: false, remoteUrl: null, webUrl: null };
    }
  });
}

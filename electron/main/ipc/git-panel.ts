 














import { execFile } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import { promisify } from "node:util";

import { wrapIpcHandler } from "./_wrap";
import { recordValue, requiredString, optionalFiniteInteger } from "./validation";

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

  async function run(cwd: string, args: string[]): Promise<string> {
    const { stdout } = await deps.run(cwd, args);
    return stdout;
  }

   
  async function assertTrusted(cwd: string): Promise<void> {
    assertCwd(cwd);
    const root = options.getTrustedRoot();
    const contained = root
      ? (() => {
          const rel = relative(root, cwd);
          return !rel.startsWith("..") && !isAbsolute(rel);
        })()
      : false;
    if (!contained && !(await options.isTrustedCwd(cwd))) {
      throw new Error(`git: cwd is not a trusted workspace (grant folder trust first): ${cwd}`);
    }
  }

   
  async function readStatus(cwd: string): Promise<GitStatusResult> {
    try {
      const stdout = await run(cwd, ["status", "--porcelain=v1", "-b"]);
      return parseStatusPorcelain(stdout);
    } catch (error) {
      if (isNotFoundRepoError(error)) return { isRepo: false, branch: "", entries: [] };
      throw error;
    }
  }

  async function status(cwd: string): Promise<GitStatusResult> {
    await assertTrusted(cwd);
    return readStatus(cwd);
  }

   
  async function repoRoot(cwd: string): Promise<string> {
    const stdout = await run(cwd, ["rev-parse", "--show-toplevel"]);
    const root = stdout.trim();
    return root || cwd;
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

  async function diff(cwd: string, rawPath: string, staged: boolean): Promise<string> {
    await assertTrusted(cwd);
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

  return { assertTrusted, status, diff, log, stage, commit };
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
}

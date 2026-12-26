/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Clean-room TypeScript bulk replace tool with workspace confinement, isolated regex evaluation,
 *  and staged write-lock rollback compensation.
 *--------------------------------------------------------------------------------------------*/

import { chmod, lstat, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import vm from "node:vm";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerGuardedTool } from "../../common/toolSafety";
import { withMultiFileWriteLocks } from "../workspace/fileWriteQueue";
import { isWithinRoot, loadWorkspaceIgnore, resolveActiveCwd, resolveToolPath } from "../workspace/paths";

const SKIP_DIRS = new Set(["node_modules", ".git", ".dev", "dist", "release", "out", "__pycache__"]);

export const MAX_SCAN_FILES = 1000;
export const MAX_CHANGED_FILES = 250;
export const MAX_FILE_BYTES = 1024 * 1024;
export const MAX_TOTAL_SCAN_BYTES = 20 * 1024 * 1024;
export const MAX_PATTERN_LENGTH = 512;
export const MAX_REPLACEMENT_LENGTH = 4096;
export const REGEX_TIMEOUT_MS = 250;
export const MAX_REGEX_MATCHES_PER_FILE = 10_000;

const SAFE_REGEX_SCRIPT = new vm.Script(
  [
    "const re = new RegExp(pattern, 'g');",
    "let count = 0;",
    "const out = input.replace(re, (m) => {",
    "  count += 1;",
    "  if (count > maxMatches) { throw new Error('Regex match limit exceeded (' + maxMatches + ')'); }",
    "  return replacement.replace(/\\$&/g, m);",
    "});",
    "({ count, out });",
  ].join("\n"),
);

export function runBoundedRegexReplace(
  pattern: string,
  input: string,
  replacement: string,
  timeoutMs = REGEX_TIMEOUT_MS,
): { count: number; out: string } {
  if (pattern.length > MAX_PATTERN_LENGTH) {
    throw new Error(`Pattern exceeds max length (${MAX_PATTERN_LENGTH})`);
  }
  try {
    // Validate regex syntax upfront
    new RegExp(pattern, "g");
  } catch (err) {
    throw new Error(`Invalid regex pattern: ${err instanceof Error ? err.message : String(err)}`);
  }

  const sandbox = Object.assign(Object.create(null), {
    pattern,
    input,
    replacement,
    maxMatches: MAX_REGEX_MATCHES_PER_FILE,
  });
  const ctx = vm.createContext(sandbox);
  return SAFE_REGEX_SCRIPT.runInContext(ctx, { timeout: timeoutMs }) as { count: number; out: string };
}

async function collectFiles(
  root: string,
  dir: string,
  ignore: ReturnType<typeof loadWorkspaceIgnore>,
  out: string[],
  budget: { totalBytes: number },
): Promise<void> {
  if (out.length >= MAX_SCAN_FILES) return;
  if (!isWithinRoot(root, dir)) return;
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const e of entries) {
    if (out.length >= MAX_SCAN_FILES) break;
    if (SKIP_DIRS.has(e.name) || e.isSymbolicLink()) continue;
    const full = join(dir, e.name);
    if (!isWithinRoot(root, full)) continue;
    const rel = relative(root, full).replace(/\\/g, "/");
    if (rel && ignore.ignores(rel)) continue;
    const info = await lstat(full).catch(() => null);
    if (!info || info.isSymbolicLink()) continue;
    if (info.isDirectory()) {
      await collectFiles(root, full, ignore, out, budget);
    } else if (info.isFile()) {
      if (info.size > MAX_FILE_BYTES) continue;
      if (budget.totalBytes + info.size > MAX_TOTAL_SCAN_BYTES) break;
      budget.totalBytes += info.size;
      out.push(full);
    }
  }
}

export interface StagedFileReplacement {
  file: string;
  nextContent: string;
}

export async function commitStagedReplacements(
  baseCwd: string,
  edits: readonly StagedFileReplacement[],
  hooks?: {
    commitRename?: (tmpPath: string, targetPath: string, index: number) => Promise<void>;
    restoreWrite?: (targetPath: string, bytes: Buffer) => Promise<void>;
  },
): Promise<void> {
  const sorted = [...edits].sort((a, b) => a.file.localeCompare(b.file));
  const commitRename = hooks?.commitRename ?? ((tmp, target) => rename(tmp, target));
  const restoreWrite = hooks?.restoreWrite ?? ((target, bytes) => writeFile(target, bytes));

  await withMultiFileWriteLocks(
    sorted.map((m) => m.file),
    async () => {
      const backups: Array<{ file: string; bytes: Buffer; mode: number }> = [];
      const staged: Array<{ file: string; tmpPath: string }> = [];
      const committed: Array<{ file: string; bytes: Buffer; mode: number }> = [];

      try {
        for (let i = 0; i < sorted.length; i++) {
          const item = sorted[i]!;
          if (!isWithinRoot(baseCwd, item.file)) {
            throw new Error(`Target escaped workspace root before commit: ${item.file}`);
          }
          const st = await lstat(item.file);
          if (st.isSymbolicLink() || !st.isFile()) {
            throw new Error(`Target is not a regular file inside workspace: ${item.file}`);
          }
          const origBytes = await readFile(item.file);
          backups.push({ file: item.file, bytes: origBytes, mode: st.mode });

          const tmpPath = join(dirname(item.file), `.app-bulk-${process.pid}-${Date.now()}-${i}.tmp`);
          if (!isWithinRoot(baseCwd, tmpPath)) {
            throw new Error(`Temp staging path escaped workspace root: ${tmpPath}`);
          }
          await writeFile(tmpPath, item.nextContent, "utf8");
          staged.push({ file: item.file, tmpPath });
        }

        for (let i = 0; i < staged.length; i++) {
          const entry = staged[i]!;
          const backup = backups[i]!;
          await commitRename(entry.tmpPath, entry.file, i);
          await chmod(entry.file, backup.mode).catch(() => undefined);
          committed.push(backup);
        }
      } catch (primaryErr) {
        const rollbackErrors: string[] = [];
        for (let i = committed.length - 1; i >= 0; i--) {
          const b = committed[i]!;
          try {
            await restoreWrite(b.file, b.bytes);
            await chmod(b.file, b.mode).catch(() => undefined);
          } catch (rbErr) {
            rollbackErrors.push(`${b.file}: ${rbErr instanceof Error ? rbErr.message : String(rbErr)}`);
          }
        }
        const primaryMsg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
        if (rollbackErrors.length > 0) {
          throw new Error(
            `Bulk replacement failed (${primaryMsg}); rollback ALSO failed for: ${rollbackErrors.join("; ")}`,
          );
        }
        throw new Error(`Bulk replacement failed and rolled back ${committed.length} file(s): ${primaryMsg}`);
      } finally {
        for (const s of staged) {
          await rm(s.tmpPath, { force: true }).catch(() => undefined);
        }
      }
    },
  );
}

export function registerBulkFsEditTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "fsReplaceInFiles",
    label: "Replace Pattern Across Files",
    description:
      "Search and replace a literal (default) or bounded-regex pattern across workspace files (supports dryRun preview, write locks, and rollback compensation).",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        pattern: { type: "string", description: "Search text or regular expression" },
        replacement: { type: "string", description: "Replacement string" },
        directory: { type: "string", description: "Relative directory scope (default '.')" },
        regex: { type: "boolean", description: "Treat pattern as RegExp (default false)" },
        dryRun: { type: "boolean", description: "Preview changed files without modifying disk (default false)" },
      },
      required: ["pattern", "replacement"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const pattern = String(params.pattern ?? "");
      if (!pattern) throw new Error("pattern must not be empty");
      if (pattern.length > MAX_PATTERN_LENGTH) {
        throw new Error(`pattern exceeds max length (${MAX_PATTERN_LENGTH})`);
      }
      const replacement = String(params.replacement ?? "");
      if (replacement.length > MAX_REPLACEMENT_LENGTH) {
        throw new Error(`replacement exceeds max length (${MAX_REPLACEMENT_LENGTH})`);
      }
      const useRegex = Boolean(params.regex);
      const dryRun = Boolean(params.dryRun);
      const scopeDir = resolveToolPath(activeCwd, typeof params.directory === "string" ? params.directory : ".");
      if (!isWithinRoot(activeCwd, scopeDir)) {
        throw new Error("Scope directory escapes workspace root.");
      }

      if (useRegex) {
        // Validate regex syntax before scanning files
        runBoundedRegexReplace(pattern, "", replacement);
      }

      const ignore = loadWorkspaceIgnore(activeCwd);
      const files: string[] = [];
      await collectFiles(activeCwd, scopeDir, ignore, files, { totalBytes: 0 });

      const matches: Array<{ file: string; count: number; nextContent: string }> = [];
      for (const file of files) {
        const buf = await readFile(file).catch(() => null);
        if (buf === null || buf.includes(0)) continue;
        const raw = buf.toString("utf8");
        let count = 0;
        let nextContent = raw;
        if (useRegex) {
          const res = runBoundedRegexReplace(pattern, raw, replacement);
          count = res.count;
          nextContent = res.out;
        } else if (raw.includes(pattern)) {
          const parts = raw.split(pattern);
          count = parts.length - 1;
          nextContent = parts.join(replacement);
        }
        if (count > 0 && nextContent !== raw) {
          if (matches.length >= MAX_CHANGED_FILES) {
            throw new Error(`Changed file limit exceeded (max ${MAX_CHANGED_FILES})`);
          }
          matches.push({ file, count, nextContent });
        }
      }

      if (!dryRun && matches.length > 0) {
        await commitStagedReplacements(activeCwd, matches);
      }

      const summary = matches.map((m) => ({
        file: relative(activeCwd, m.file).replace(/\\/g, "/"),
        replacements: m.count,
      }));
      return {
        content: [{ type: "text", text: JSON.stringify({ dryRun, filesChanged: summary.length, files: summary }) }],
        details: {
          ok: true,
          dryRun,
          filesChanged: summary.length,
          atomicGuarantee: "staged-per-file-with-rollback-compensation",
        },
      };
    },
  });
}

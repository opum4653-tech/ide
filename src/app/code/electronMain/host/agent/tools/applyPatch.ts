/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from "node:fs";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { applyHealedReplace } from "./fs/editHealing";
import { recordModelEditOutcome } from "./fs/editLearning";
import { withFileWriteLock, withMultiFileWriteLocks } from "./fs/fileWriteQueue";
import { isUnsafePathSyntax, isWithinRoot, resolveToolPath } from "./fs/paths";
import { cleanupWindowsSandboxAcl } from "../../../deepseek/windowsSandbox";

const execFileAsync = promisify(execFile);

interface ParsedHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  body: string;
}
interface ParsedDiff {
  filePath: string;
  hunks: ParsedHunk[];
}

const HUNK_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

function parseUnifiedDiff(filePath: string, patch: string): ParsedDiff {
  const lines = patch.split(/\r?\n/);
  const hunks: ParsedHunk[] = [];
  let i = 0;
  while (i < lines.length && !HUNK_RE.test(lines[i])) i++;
  while (i < lines.length) {
    const m = lines[i].match(HUNK_RE);
    if (!m) break;
    const oldStart = Number(m[1]);
    const oldLines = m[2] ? Number(m[2]) : 1;
    const newStart = Number(m[3]);
    const newLines = m[4] ? Number(m[4]) : 1;
    const bodyLines: string[] = [];
    i++;
    while (
      i < lines.length &&
      !HUNK_RE.test(lines[i]) &&
      !lines[i].startsWith("--- ") &&
      !lines[i].startsWith("+++ ")
    ) {
      bodyLines.push(lines[i]);
      i++;
    }
    hunks.push({ oldStart, oldLines, newStart, newLines, body: bodyLines.join("\n") });
  }
  if (hunks.length === 0) {
    throw new Error("apply_patch: patch did not contain any hunks for " + filePath);
  }
  return { filePath, hunks };
}

function applyHunks(original: string, parsed: ParsedDiff): string {
  const origLines = original.split("\n");
   
  const hunks = [...parsed.hunks].sort((a, b) => b.oldStart - a.oldStart);
  for (const h of hunks) {
    const startIdx = h.oldStart - 1;
    const newLines: string[] = [];
    for (const raw of h.body.split("\n")) {
       
      if (raw === "") continue;
      const prefix = raw[0];
      if (prefix === "+" || prefix === " ") newLines.push(raw.slice(1));
      else if (prefix === "-") continue;
      else if (prefix === "\\") continue;
      else throw new Error("apply_patch: malformed hunk line '" + raw.slice(0, 20) + "'");
    }
    origLines.splice(startIdx, h.oldLines, ...newLines);
  }
  return origLines.join("\n");
}

interface CodexFilePatch {
  action: "add" | "delete" | "update";
  path: string;
  moveTo?: string;
  lines: string[];
}

function isCodexEnvelopePatch(patch: string): boolean {
  return /(?:^|\n)\*\*\* (?:Begin Patch|Update File:|Add File:|Delete File:)/.test(patch);
}

function parseCodexEnvelopePatch(patch: string): CodexFilePatch[] {
  const lines = patch.replace(/\r\n/g, "\n").split("\n");
  const ops: CodexFilePatch[] = [];
  let current: CodexFilePatch | null = null;

  for (const line of lines) {
    if (line === "*** Begin Patch" || line === "*** End Patch" || line === "*** End of File") {
      continue;
    }
    if (line.startsWith("*** Add File: ")) {
      if (current) ops.push(current);
      current = { action: "add", path: line.slice("*** Add File: ".length).trim(), lines: [] };
      continue;
    }
    if (line.startsWith("*** Delete File: ")) {
      if (current) ops.push(current);
      current = { action: "delete", path: line.slice("*** Delete File: ".length).trim(), lines: [] };
      continue;
    }
    if (line.startsWith("*** Update File: ")) {
      if (current) ops.push(current);
      current = { action: "update", path: line.slice("*** Update File: ".length).trim(), lines: [] };
      continue;
    }
    if (current && current.action === "update" && line.startsWith("*** Move to: ")) {
      current.moveTo = line.slice("*** Move to: ".length).trim();
      continue;
    }
    if (current) {
      current.lines.push(line);
    }
  }
  if (current) ops.push(current);
  if (ops.length === 0) {
    throw new Error("apply_patch: Codex patch envelope contained no file operations.");
  }
  return ops;
}

function applyCodexUpdateLines(original: string, patchLines: string[]): string {
  const chunks: string[][] = [];
  let activeChunk: string[] = [];
  for (const line of patchLines) {
    if (line.startsWith("@@")) {
      if (activeChunk.length > 0) chunks.push(activeChunk);
      activeChunk = [];
    } else {
      activeChunk.push(line);
    }
  }
  if (activeChunk.length > 0) chunks.push(activeChunk);

  let content = original;
  for (const chunk of chunks) {
    const oldLines: string[] = [];
    const newLines: string[] = [];
    for (const raw of chunk) {
      if (raw.startsWith("+")) newLines.push(raw.slice(1));
      else if (raw.startsWith("-")) oldLines.push(raw.slice(1));
      else if (raw.startsWith(" ")) {
        oldLines.push(raw.slice(1));
        newLines.push(raw.slice(1));
      } else if (raw === "") {
        oldLines.push("");
        newLines.push("");
      }
    }
    const oldText = oldLines.join("\n");
    const newText = newLines.join("\n");
    if (!oldText) {
      content = content ? `${content.replace(/\n$/, "")}\n${newText}` : newText;
      continue;
    }
    const res = applyHealedReplace(content, oldText, newText, 1);
    if (!res.matched || res.updatedContent === undefined) {
      throw new Error(
        res.ambiguous
          ? `apply_patch: ambiguous chunk matched ${res.occurrences} times; add context lines.`
          : "apply_patch: failed to match Codex update chunk in target file.",
      );
    }
    content = res.updatedContent;
  }
  return content;
}

export interface ApplyCommandSandbox {
  confine(
    argv: readonly string[],
    policy?: { mode?: "read-only" | "workspace-write" | "danger-full-access"; workspaceRoot?: string },
  ): { argv: readonly string[]; envPatch?: Record<string, string>; enforcement: string };
}

export interface AppApplyPatchConfig {
  trustedCwd: string;
  dryRun?: boolean;
   
  sandbox?: ApplyCommandSandbox;
}

export default function appApplyPatch(
  config: AppApplyPatchConfig,
): ExtensionFactory {
  const trustedRoot = resolve(config.trustedCwd);
  const sandbox = config.sandbox;
  return (pi) => {
  const api = pi;
  if (typeof api.registerTool !== "function") return;

  const isPathTrusted = (filePath: string): boolean => {
    if (!isAbsolute(filePath)) {
      throw new Error("apply_patch: file_path must be absolute, got '" + filePath + "'");
    }
    return isWithinRoot(trustedRoot, filePath);
  };

  api.registerTool({
    name: "apply_patch",
    label: "Apply patch",
    description:
      "Apply a unified diff (@@ -X,Y +A,B @@) or Codex *** Begin Patch multi-file patch under the trusted workspace. " +
      "Faster and safer than rewriting whole files.",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        file_path: { type: "string", description: "Target file path for unified diffs (optional for *** Begin Patch multi-file patches)" },
        patch: { type: "string", description: "Unified diff or *** Begin Patch content" },
        dry_run: { type: "boolean", description: "If true, return a preview without writing" },
      },
      required: ["patch"],
    },
    execute: async (_toolCallId, params, _signal, _onUpdate, ctx) => {
      const p = (params ?? {}) as { file_path?: unknown; patch?: unknown; dry_run?: unknown };
      const filePath = p.file_path !== undefined ? String(p.file_path) : "";
      const patch = String(p.patch ?? "");
      const dryRun = Boolean(p.dry_run) || config.dryRun;
      const modelId = String((ctx as { model?: { id?: string } } | undefined)?.model?.id ?? "default");
      const details = { applied: false, hunks: 0, file: filePath, preview: undefined as string | undefined, error: undefined as string | undefined };
      const fail = (msg: string) => {
        recordModelEditOutcome(modelId, "apply_patch", false);
        return {
          content: [{ type: "text" as const, text: "apply_patch failed: " + msg }],
          details: { ...details, error: msg },
        };
      };
      const activeRoot = resolve((ctx as { cwd?: string } | undefined)?.cwd || trustedRoot);
      const resolvePatchPath = (candidate: string): string =>
        isAbsolute(candidate) ? resolve(candidate) : resolve(activeRoot, candidate);
      const isActivePathTrusted = (candidate: string): boolean => {
        if (isUnsafePathSyntax(candidate)) return false;
        const abs = resolvePatchPath(candidate);
        return isWithinRoot(activeRoot, abs) || isWithinRoot(trustedRoot, abs);
      };
      try {
        if (isCodexEnvelopePatch(patch)) {
          const ops = parseCodexEnvelopePatch(patch);
          const lockPaths = ops.flatMap((op) =>
            op.moveTo ? [resolvePatchPath(op.path), resolvePatchPath(op.moveTo)] : [resolvePatchPath(op.path)],
          );
          for (const target of lockPaths) {
            if (!isActivePathTrusted(target)) {
              return fail("path outside trusted workspace: " + target);
            }
          }
          return await withMultiFileWriteLocks(lockPaths, async () => {
            const diffs: Array<{ path: string; old: string; new: string; isNew: boolean }> = [];
            for (const op of ops) {
              const absPath = resolvePatchPath(op.path);
              const absDest = op.moveTo ? resolvePatchPath(op.moveTo) : absPath;
              if (op.action === "add") {
                const body = op.lines.map((l) => (l.startsWith("+") ? l.slice(1) : l)).join("\n");
                if (!dryRun) {
                  await mkdir(dirname(absPath), { recursive: true });
                  await writeFile(absPath, body, "utf8");
                }
                diffs.push({ path: absPath, old: "", new: body, isNew: true });
              } else if (op.action === "delete") {
                const orig = existsSync(absPath) ? await readFile(absPath, "utf8") : "";
                if (!dryRun && existsSync(absPath)) {
                  await unlink(absPath);
                }
                diffs.push({ path: absPath, old: orig, new: "", isNew: false });
              } else {
                if (!existsSync(absPath)) {
                  throw new Error("apply_patch: file not found: " + absPath);
                }
                const orig = await readFile(absPath, "utf8");
                const next = applyCodexUpdateLines(orig, op.lines);
                if (!dryRun) {
                  await mkdir(dirname(absDest), { recursive: true });
                  await writeFile(absDest, next, "utf8");
                  if (absDest !== absPath && existsSync(absPath)) {
                    await unlink(absPath);
                  }
                }
                diffs.push({ path: absDest, old: orig, new: next, isNew: false });
              }
            }
            recordModelEditOutcome(modelId, "apply_patch", true);
            return {
              content: [{ type: "text" as const, text: `${dryRun ? "dry_run: " : ""}applied ${ops.length} patch operation(s): ${diffs.map((d) => d.path).join(", ")}` }],
              details: { ...details, applied: !dryRun, hunks: ops.length, diffs },
            };
          });
        }

        if (!filePath) return fail("file_path is required for unified diff patches");
        if (!isAbsolute(filePath)) return fail("file_path must be absolute, got '" + filePath + "'");
        if (!isActivePathTrusted(filePath)) return fail("path outside the trusted workspace " + activeRoot);
        return await withFileWriteLock(resolve(filePath), async () => {
          const parsed = parseUnifiedDiff(filePath, patch);
          const existed = existsSync(filePath);
          const original = existed ? await readFile(filePath, "utf8") : "";
          const next = applyHunks(original, parsed);
          const preview = next.split("\n").slice(0, 8).join("\n") +
            (next.split("\n").length > 8 ? "\n..." : "");
          if (dryRun) {
            return {
              content: [{ type: "text" as const, text: "dry_run: " + parsed.hunks.length + " hunks ready for " + filePath }],
              details: { ...details, hunks: parsed.hunks.length, preview },
            };
          }
          const tmp = join(dirname(filePath), "." + randomUUID() + ".apply-patch.tmp");
          await writeFile(tmp, next, "utf8");
          try {
            await rename(tmp, filePath);
          } catch (renameErr) {
            try {
              await unlink(tmp);
            } catch {
              // ignore cleanup failure
            }
            throw renameErr;
          }
          recordModelEditOutcome(modelId, "apply_patch", true);
          return {
            content: [{ type: "text" as const, text: "applied " + parsed.hunks.length + " hunks to " + filePath }],
            details: {
              ...details,
              applied: true,
              hunks: parsed.hunks.length,
              preview,
              diffs: [{ path: resolve(filePath), old: original, new: next, isNew: !existed }],
            },
          };
        });
      } catch (e) {
        return fail(e instanceof Error ? e.message : String(e));
      }
    },
  });

  api.registerTool({
    name: "apply_command",
    label: "Apply command",
    description:
      "Run a shell command and return its exit code, stdout, stderr, and " +
      "duration. Use for non-trivial shell operations; structured result is " +
      "easier to render in the UI than a free-form Bash tool call.",
    parameters: {
      type: "object",
      properties: {
        command: { type: "string", description: "Shell command to run" },
        cwd: { type: "string", description: "Working directory (defaults to trusted workspace)" },
        timeout_ms: { type: "number", description: "Timeout in milliseconds (default 30000)" },
      },
      required: ["command"],
    },
    execute: async (_toolCallId, params, _signal, _onUpdate, ctx) => {
      const p = (params ?? {}) as { command?: unknown; cwd?: unknown; timeout_ms?: unknown };
      const command = String(p.command ?? "");
      const timeout = Number(p.timeout_ms ?? 30000);
      const start = Date.now();
      let resolvedCwd: string;
      try {
        resolvedCwd = p.cwd !== undefined && String(p.cwd).trim() ? resolveToolPath(trustedRoot, p.cwd) : trustedRoot;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text" as const, text: msg }],
          details: { exit_code: 1, stdout: "", stderr: msg, duration_ms: Date.now() - start, error: msg, sandboxed: false },
        };
      }
      if (!isWithinRoot(trustedRoot, resolvedCwd)) {
        const msg = `shell: cwd escapes trusted workspace root: ${resolvedCwd}`;
        return {
          content: [{ type: "text" as const, text: msg }],
          details: { exit_code: 1, stdout: "", stderr: msg, duration_ms: Date.now() - start, error: msg, sandboxed: false },
        };
      }

      if (ctx?.ui?.confirm && !(await ctx.ui.confirm(
        "Execute Command",
        `${command}${resolvedCwd !== trustedRoot ? ` (cwd: ${resolvedCwd})` : ""}`,
      ))) {
        return {
          content: [{ type: "text" as const, text: "User declined to execute the command." }],
          details: { exit_code: 1, stdout: "", stderr: "permission denied by user", duration_ms: Date.now() - start, error: "permission denied by user", sandboxed: false },
        };
      }

      let argv: readonly string[] = process.platform === "win32"
        ? [process.env.COMSPEC || "cmd.exe", "/d", "/s", "/c", command]
        : ["/bin/sh", "-c", command];
      let sandboxed = false;
      let sandboxEnvPatch: Record<string, string> | undefined;
      if (sandbox) {
        try {
          const confined = sandbox.confine(argv, { mode: "workspace-write", workspaceRoot: trustedRoot });
          argv = confined.argv;
          sandboxEnvPatch = confined.envPatch;
          sandboxed = confined.enforcement === "full";
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          return {
            content: [{ type: "text" as const, text: `Sandbox confinement failed: ${msg}` }],
            details: { exit_code: 1, stdout: "", stderr: msg, duration_ms: Date.now() - start, error: "sandbox confinement failed", sandboxed: false },
          };
        }
      }
      try {
        const { stdout, stderr } = await execFileAsync(argv[0], argv.slice(1) as string[], {
          cwd: resolvedCwd,
          ...(sandboxEnvPatch ? { env: { ...process.env, ...sandboxEnvPatch } } : {}),
          timeout,
          maxBuffer: 16 * 1024 * 1024,
          ...(_signal ? { signal: _signal } : {}),
        });
        return {
          content: [{ type: "text" as const, text: stdout }],
          details: { exit_code: 0, stdout, stderr, duration_ms: Date.now() - start, sandboxed },
        };
      } catch (e: unknown) {
        const err = e as { stdout?: string; stderr?: string; code?: number; killed?: boolean };
        return {
          content: [{ type: "text" as const, text: err.stderr ?? (e instanceof Error ? e.message : String(e)) }],
          details: {
            exit_code: typeof err.code === "number" ? err.code : 1,
            stdout: err.stdout ?? "",
            stderr: err.stderr ?? (e instanceof Error ? e.message : String(e)),
            duration_ms: Date.now() - start,
            error: err.killed ? "command timed out" : undefined,
            sandboxed,
          },
        };
      } finally {
        if (sandboxed) {
          cleanupWindowsSandboxAcl(trustedRoot);
        }
      }
    },
  });
};
}

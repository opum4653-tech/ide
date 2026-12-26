/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { promisify } from "node:util";

import { ninsorAgentHome } from "../../../platform/agent/node/host/core/hostPaths";
import { wrapIpcHandler } from "./wrap";
import { optionalString, recordValue, requiredString } from "./validation";

const execFileAsync = promisify(execFile);

const MAX_FILE_BYTES = 256 * 1024;
const MAX_CHECKPOINT_FILES = 60;
const MAX_TOTAL_BYTES = 2 * 1024 * 1024;
const MAX_CHECKPOINTS_PER_SESSION = 30;

export interface CheckpointFileRecord {
  path: string;
  existed: boolean;
  content?: string;
}

export interface WorkspaceCheckpointMeta {
  id: string;
  sessionId: string;
  cwd: string;
  label: string;
  createdAt: string;
  headCommit?: string;
  fileCount: number;
  files: string[];
}

interface StoredCheckpoint extends WorkspaceCheckpointMeta {
  records: CheckpointFileRecord[];
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 96) || "default";
}

function checkpointsDir(sessionId: string): string {
  return join(ninsorAgentHome(), "checkpoints", sanitizeId(sessionId));
}

async function runGitSafe(cwd: string, args: string[]): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync("git", args, {
      cwd,
      timeout: 10_000,
      maxBuffer: 4 * 1024 * 1024,
      windowsHide: true,
    });
    return stdout;
  } catch {
    return null;
  }
}

function resolveInside(root: string, relPath: string): string {
  const full = resolve(root, relPath);
  const rel = relative(root, full);
  if (rel.startsWith("..") || isAbsolute(rel)) {
    throw new Error(`checkpoint: path escapes workspace: ${relPath}`);
  }
  return full;
}

export function registerCheckpointsIpc(options: {
  getTrustedRoot: () => string | null;
  isTrustedCwd: (cwd: string) => Promise<boolean>;
}): void {
  const assertTrusted = async (cwd: string) => {
    if (!isAbsolute(cwd)) throw new Error("checkpoint: cwd must be an absolute path");
    const root = options.getTrustedRoot();
    const contained = root
      ? (() => {
          const rel = relative(root, cwd);
          return !rel.startsWith("..") && !isAbsolute(rel);
        })()
      : false;
    if (!contained && !(await options.isTrustedCwd(cwd))) {
      throw new Error(`checkpoint: cwd is not trusted: ${cwd}`);
    }
  };

  wrapIpcHandler("checkpoint:create", async (_e, args: unknown) => {
    const input = recordValue(args ?? {}, "checkpoint:create payload");
    const sessionId = requiredString(input.sessionId, "sessionId");
    const cwd = requiredString(input.cwd, "cwd");
    const label = optionalString(input.label, "label") ?? "Turn snapshot";
    await assertTrusted(cwd);

    const statusRaw = await runGitSafe(cwd, ["status", "--porcelain=v1", "-uno"]);
    const headRaw = await runGitSafe(cwd, ["rev-parse", "--short", "HEAD"]);
    const dirtyPaths = new Set<string>();

    if (statusRaw) {
      for (const line of statusRaw.split(/\r?\n/)) {
        if (line.length < 4) continue;
        let pathPart = line.slice(3).trim();
        const arrow = pathPart.indexOf(" -> ");
        if (arrow >= 0) pathPart = pathPart.slice(arrow + 4).trim();
        if (pathPart) dirtyPaths.add(pathPart);
        if (dirtyPaths.size >= MAX_CHECKPOINT_FILES) break;
      }
    }

    const records: CheckpointFileRecord[] = [];
    let totalBytes = 0;
    for (const relPath of dirtyPaths) {
      try {
        const abs = resolveInside(cwd, relPath);
        const st = await fs.stat(abs).catch(() => null);
        if (!st || !st.isFile()) {
          records.push({ path: relPath, existed: false });
          continue;
        }
        if (st.size > MAX_FILE_BYTES || totalBytes + st.size > MAX_TOTAL_BYTES) continue;
        const content = await fs.readFile(abs, "utf8");
        totalBytes += Buffer.byteLength(content, "utf8");
        records.push({ path: relPath, existed: true, content });
      } catch {
        continue;
      }
    }

    const id = `cp-${Date.now()}-${randomUUID().slice(0, 6)}`;
    const snapshot: StoredCheckpoint = {
      id,
      sessionId,
      cwd,
      label: label.slice(0, 120),
      createdAt: new Date().toISOString(),
      headCommit: headRaw?.trim() || undefined,
      fileCount: records.length,
      files: records.map((r) => r.path),
      records,
    };

    const dir = checkpointsDir(sessionId);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(join(dir, `${id}.json`), JSON.stringify(snapshot), "utf8");

    const allFiles = (await fs.readdir(dir)).filter((f) => f.endsWith(".json")).sort();
    if (allFiles.length > MAX_CHECKPOINTS_PER_SESSION) {
      const toDelete = allFiles.slice(0, allFiles.length - MAX_CHECKPOINTS_PER_SESSION);
      await Promise.all(toDelete.map((f) => fs.unlink(join(dir, f)).catch(() => undefined)));
    }

    const { records: _omit, ...meta } = snapshot;
    void _omit;
    return meta;
  });

  wrapIpcHandler("checkpoint:list", async (_e, args: unknown) => {
    const input = recordValue(args ?? {}, "checkpoint:list payload");
    const sessionId = requiredString(input.sessionId, "sessionId");
    const dir = checkpointsDir(sessionId);
    let entries: string[] = [];
    try {
      entries = (await fs.readdir(dir)).filter((f) => f.endsWith(".json")).sort().reverse();
    } catch {
      return { checkpoints: [] };
    }
    const checkpoints: WorkspaceCheckpointMeta[] = [];
    for (const file of entries.slice(0, MAX_CHECKPOINTS_PER_SESSION)) {
      try {
        const raw = JSON.parse(await fs.readFile(join(dir, file), "utf8")) as StoredCheckpoint;
        const { records: _omit, ...meta } = raw;
        void _omit;
        checkpoints.push(meta);
      } catch {
        continue;
      }
    }
    return { checkpoints };
  });

  wrapIpcHandler("checkpoint:restore", async (_e, args: unknown) => {
    const input = recordValue(args ?? {}, "checkpoint:restore payload");
    const sessionId = requiredString(input.sessionId, "sessionId");
    const checkpointId = sanitizeId(requiredString(input.checkpointId, "checkpointId"));
    const dir = checkpointsDir(sessionId);
    const snapPath = join(dir, `${checkpointId}.json`);
    const snapshot = JSON.parse(await fs.readFile(snapPath, "utf8")) as StoredCheckpoint;

    await assertTrusted(snapshot.cwd);

    // If workspace is a git repo, restore tracked modified files back to snapshot baseline first,
    // then replay exact dirty file records captured at checkpoint time.
    const currentDirty = await runGitSafe(snapshot.cwd, ["status", "--porcelain=v1"]);
    const snapshotSet = new Set(snapshot.records.map((r) => r.path));
    if (currentDirty) {
      for (const line of currentDirty.split(/\r?\n/)) {
        if (line.length < 4) continue;
        const x = line[0];
        const y = line[1];
        let relPath = line.slice(3).trim();
        const arrow = relPath.indexOf(" -> ");
        if (arrow >= 0) relPath = relPath.slice(arrow + 4).trim();
        if (!relPath || snapshotSet.has(relPath)) continue;
        if (x === "?" && y === "?") {
          await fs.unlink(resolveInside(snapshot.cwd, relPath)).catch(() => undefined);
        } else {
          await runGitSafe(snapshot.cwd, ["checkout", "--", relPath]);
        }
      }
    }

    const restored: string[] = [];
    for (const record of snapshot.records) {
      const abs = resolveInside(snapshot.cwd, record.path);
      if (!record.existed) {
        await fs.unlink(abs).catch(() => undefined);
      } else if (typeof record.content === "string") {
        await fs.mkdir(dirname(abs), { recursive: true });
        await fs.writeFile(abs, record.content, "utf8");
      }
      restored.push(record.path);
    }

    return { ok: true, restoredCount: restored.length, restoredFiles: restored };
  });
}

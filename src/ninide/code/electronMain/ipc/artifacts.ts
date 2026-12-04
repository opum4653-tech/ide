/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFile, stat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";

import { wrapIpcHandler } from "./wrap";
import { recordValue, requiredString } from "./validation";
import { listFileSnapshots, restoreFileSnapshots, type FileSnapshot } from "../host/agent/sessions/rewindSnapshot";

import { state as agentHostState } from "../host/agent/mainAgent/agentHost";

export interface ArtifactIndexEntry {
  path: string;
  name: string;
   
  revisions: number;
  firstTouchedAt: number;
  lastTouchedAt: number;
   
  lastKnownExists: boolean;
  tools: string[];
}

function groupByPath(entries: FileSnapshot[]): ArtifactIndexEntry[] {
  const byPath = new Map<string, ArtifactIndexEntry>();
  for (const entry of entries) {
    const existing = byPath.get(entry.path);
    if (!existing) {
      byPath.set(entry.path, {
        path: entry.path,
        name: entry.path.split(/[\\/]/).pop() || entry.path,
        revisions: 1,
        firstTouchedAt: entry.capturedAt,
        lastTouchedAt: entry.capturedAt,
        lastKnownExists: entry.exists,
        tools: [entry.tool],
      });
      continue;
    }
    existing.revisions += 1;
    existing.firstTouchedAt = Math.min(existing.firstTouchedAt, entry.capturedAt);
     
    existing.lastKnownExists = entry.exists;
    if (!existing.tools.includes(entry.tool)) existing.tools.push(entry.tool);
  }
  return [...byPath.values()].sort((a, b) => b.lastTouchedAt - a.lastTouchedAt);
}

export function registerArtifactsIpc(): void {
  wrapIpcHandler("artifacts:index", async (_e, args?: unknown) => {
    const input = (args ?? {}) as { sessionId?: unknown };
    const sessionId = requiredString(input.sessionId, "sessionId");
    const snapshots = await listFileSnapshots(sessionId);
    return { sessionId, artifacts: groupByPath(snapshots), total: snapshots.length };
  });

  wrapIpcHandler("artifacts:history", async (_e, args: unknown) => {
    const input = recordValue(args, "artifacts:history payload");
    const sessionId = requiredString(input.sessionId, "sessionId");
    const path = requiredString(input.path, "path");
    const snapshots = (await listFileSnapshots(sessionId)).filter((entry) => entry.path === path);
    const current = await readCurrent(path);
    return {
      path,
      current,
      versions: snapshots.map((entry) => ({
        toolCallId: entry.toolCallId,
        promptId: entry.promptId,
        tool: entry.tool,
        exists: entry.exists,
         
        bytes: entry.exists ? Buffer.byteLength(entry.content ?? "", "utf8") : 0,
        capturedAt: entry.capturedAt,
      })),
    };
  });

  wrapIpcHandler("artifacts:restore", async (_e, args: unknown) => {
    const input = recordValue(args, "artifacts:restore payload");
    const sessionId = requiredString(input.sessionId, "sessionId");
    const promptId = requiredString(input.promptId, "promptId");
    const result = await restoreFileSnapshots(agentHostState, sessionId, promptId);
    return { ...result };
  });

  wrapIpcHandler("artifacts:diff", async (_e, args: unknown) => {
    const input = recordValue(args, "artifacts:diff payload");
    const path = requiredString(input.path, "path");
    const snapshotContent = typeof input.content === "string" ? input.content : null;
    const before = snapshotContent ?? "";
    const after = await readCurrent(path);
    const patch = buildUnified(path, before, after);
    return { path, patch };
  });
}

async function readCurrent(path: string, cwd?: string): Promise<string> {
  const base = cwd || (await import("../host/agent/mainAgent/core/hostPaths")).defaultAgentWorkspaceDir();
  const absolute = resolve(isAbsolute(path) ? path : resolve(base, path));
  try {
    const info = await stat(absolute, { throwIfNoEntry: false });
    if (!info || !info.isFile()) return "";
    return await readFile(absolute, "utf8");
  } catch {
    return "";
  }
}

function buildUnified(path: string, before: string, after: string): string {
  const beforeLines = before.split("\n");
  const afterLines = after.split("\n");
  const beforeSet = new Map<string, number>();
  beforeLines.forEach((line, index) => {
    const count = beforeSet.get(line) ?? 0;
    beforeSet.set(line, count + 1);
  });
  const removed = beforeLines.filter((line) => {
    const count = beforeSet.get(line) ?? 0;
    if (count > 0) {
      beforeSet.set(line, count - 1);
      return false;
    }
    return true;
  });
  const afterSet = new Map<string, number>();
  afterLines.forEach((line) => afterSet.set(line, (afterSet.get(line) ?? 0) + 1));
  const added = afterLines.filter((line) => {
    const count = afterSet.get(line) ?? 0;
    if (count > 0) {
      afterSet.set(line, count - 1);
      return false;
    }
    return true;
  });
  const lines = [`--- a/${path}`, `+++ b/${path}`, `@@ -1,${beforeLines.length} +1,${afterLines.length} @@`];
  for (const line of removed) lines.push(`-${line}`);
  for (const line of added) lines.push(`+${line}`);
  return `${lines.join("\n")}\n`;
}

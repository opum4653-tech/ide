/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFile, rename } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { RewindBlobStore } from "@app/storage";
import { ninsorAgentHome } from "../../../../platform/agent/node/host/core/hostPaths";

export interface FileSnapshot {
  toolCallId: string;
  promptId: string | null;
  tool: "write" | "edit" | string;
  path: string;
  exists: boolean;
  content: string | null;
  capturedAt: number;
}

export interface FileDecisionRecord {
  path: string;
  action: "keep" | "undo";
  toolCallIds: string[];
  decidedAt: number;
}

export interface KeepFileInput {
  filePath: string;
  toolCallIds?: readonly string[];
}

export interface SessionFileDecisionsResponse {
  decisions: FileDecisionRecord[];
  snapshotPaths: string[];
}

export interface RewindSnapshotFile {
  sessions: Record<string, Record<string, FileSnapshot[]>>;
  decisions?: Record<string, Record<string, FileDecisionRecord>>;
}

const migratedLegacyPaths = new Set<string>();

export async function legacyRewindSnapshotPath(): Promise<string> {
  return join(ninsorAgentHome(), "app-rewind-snapshots.json");
}

export function toSnapshotPathKey(filePath: string): string {
  const normalized = resolve(filePath);
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

export function sameSnapshotPath(a: string, b: string): boolean {
  return toSnapshotPathKey(a) === toSnapshotPathKey(b);
}

export function mergeUniqueIds(existing: readonly string[] = [], incoming: readonly string[] = []): string[] {
  const seen = new Set<string>(existing);
  for (const id of incoming) {
    if (id) seen.add(id);
  }
  return [...seen];
}

export function recordSessionDecision(
  snapshot: RewindSnapshotFile,
  sessionId: string,
  absPath: string,
  action: "keep" | "undo",
  toolCallIds: readonly string[] = [],
): void {
  const decisions = (snapshot.decisions ??= {});
  const byPath = (decisions[sessionId] ??= {});
  const key = toSnapshotPathKey(absPath);
  const prev = byPath[key];
  byPath[key] = {
    path: resolve(absPath),
    action,
    toolCallIds: mergeUniqueIds(prev?.toolCallIds, toolCallIds),
    decidedAt: Date.now(),
  };
}

export async function syncSingleSessionToStore(
  store: RewindBlobStore,
  sessionId: string,
  sessionMap: Record<string, FileSnapshot[]>,
  decisionMap: Record<string, FileDecisionRecord>,
): Promise<void> {
  const promptInput: Record<
    string,
    Array<{
      toolCallId: string;
      toolName: string;
      pathKey: string;
      filePath: string;
      exists: boolean;
      content: string | null;
      capturedAt: number;
    }>
  > = {};
  for (const [promptId, list] of Object.entries(sessionMap)) {
    promptInput[promptId] = list.map((entry) => ({
      toolCallId: entry.toolCallId,
      toolName: entry.tool,
      pathKey: toSnapshotPathKey(entry.path),
      filePath: entry.path,
      exists: entry.exists,
      content: entry.content,
      capturedAt: entry.capturedAt,
    }));
  }

  const decisionInput: Record<
    string,
    {
      pathKey: string;
      filePath: string;
      action: "keep" | "undo";
      toolCallIds: string[];
      decidedAt: number;
    }
  > = {};
  for (const [key, dec] of Object.entries(decisionMap)) {
    decisionInput[key] = {
      pathKey: key,
      filePath: dec.path,
      action: dec.action,
      toolCallIds: dec.toolCallIds,
      decidedAt: dec.decidedAt,
    };
  }

  await store.syncSessionState(sessionId, promptInput, decisionInput);
}

export async function importLegacyJsonIfPresent(store: RewindBlobStore): Promise<void> {
  const legacyPath = await legacyRewindSnapshotPath();
  if (migratedLegacyPaths.has(legacyPath)) return;
  migratedLegacyPaths.add(legacyPath);
  let raw: string;
  try {
    raw = await readFile(legacyPath, "utf8");
  } catch {
    return;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<RewindSnapshotFile>;
    const legacySessions = parsed.sessions ?? {};
    const legacyDecisions = parsed.decisions ?? {};
    const sids = new Set([...Object.keys(legacySessions), ...Object.keys(legacyDecisions)]);
    for (const sid of sids) {
      await syncSingleSessionToStore(
        store,
        sid,
        legacySessions[sid] ?? {},
        legacyDecisions[sid] ?? {},
      );
    }
    await rename(legacyPath, `${legacyPath}.migrated`).catch(() => undefined);
  } catch {
    // Ignore corrupt legacy JSON cleanly without breaking SQLite rewind
  }
}

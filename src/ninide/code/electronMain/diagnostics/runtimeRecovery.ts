/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createRequire } from "node:module";
import { existsSync, openSync, readSync, closeSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { agentHome } from "@ninide/storage";

const require = createRequire(import.meta.url);
const { DatabaseSync: DatabaseSyncConstructor } = require("node:sqlite") as {
  DatabaseSync: new (path: string) => DatabaseSync;
};

const COMPACT_TRIGGER_BYTES = 6 * 1024 * 1024;
const COMPACT_TAIL_WINDOW_BYTES = 2 * 1024 * 1024;
const COMPACT_TARGET_MAX_BYTES = 2 * 1024 * 1024;
const WAL_CHECKPOINT_THRESHOLD_BYTES = 1 * 1024 * 1024;
const MAX_PERF_TRACES = 15;
const MAX_INCIDENTS = 25;

export interface RecoveryReport {
  eventsCompacted: boolean;
  eventsBytesBefore: number;
  eventsBytesAfter: number;
  walsCheckpointed: number;
  staleTracesPruned: number;
  staleIncidentsPruned: number;
}

function compactEventJsonLine(line: string): string | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed) as {
      type?: unknown;
      sequence?: unknown;
      payload?: Record<string, unknown>;
    };
    if (typeof parsed?.sequence !== "number") return null;
    if (
      (parsed.type === "assistant/message_update"
        || parsed.type === "assistant/update"
        || parsed.type === "message_update")
      && parsed.payload
      && typeof parsed.payload === "object"
    ) {
      const { message: _msg, ...restPayload } = parsed.payload;
      const ame = restPayload.assistantMessageEvent;
      if (ame && typeof ame === "object" && !Array.isArray(ame)) {
        const { partial: _partial, ...restAme } = ame as Record<string, unknown>;
        return JSON.stringify({
          ...parsed,
          payload: { ...restPayload, assistantMessageEvent: restAme },
        });
      }
      return JSON.stringify({ ...parsed, payload: restPayload });
    }
    return JSON.stringify(parsed);
  } catch {
    return null;
  }
}

/**
 * Compacts an oversized `ninide-events.jsonl` file in O(N) before `SessionEventLog.load()`
 * opens it, preventing startup event-loop freezes caused by bloated historical deltas.
 */
export function compactEventLogFile(eventsPath: string, force = false): { compacted: boolean; beforeBytes: number; afterBytes: number } {
  if (!existsSync(eventsPath)) return { compacted: false, beforeBytes: 0, afterBytes: 0 };
  let beforeBytes = 0;
  try {
    beforeBytes = statSync(eventsPath).size;
  } catch {
    return { compacted: false, beforeBytes: 0, afterBytes: 0 };
  }
  if (!force && beforeBytes <= COMPACT_TRIGGER_BYTES) {
    return { compacted: false, beforeBytes, afterBytes: beforeBytes };
  }

  const readLen = Math.min(beforeBytes, COMPACT_TAIL_WINDOW_BYTES);
  const startPos = Math.max(0, beforeBytes - readLen);
  const buffer = Buffer.alloc(readLen);
  const fd = openSync(eventsPath, "r");
  try {
    readSync(fd, buffer, 0, readLen, startPos);
  } finally {
    closeSync(fd);
  }

  const rawLines = buffer.toString("utf8").split(/\r?\n/);
  if (startPos > 0) rawLines.shift();

  const keptLines: string[] = [];
  let totalBytes = 0;
  for (let i = rawLines.length - 1; i >= 0; i -= 1) {
    const compacted = compactEventJsonLine(rawLines[i]!);
    if (!compacted) continue;
    const line = `${compacted}\n`;
    const bytes = Buffer.byteLength(line, "utf8");
    if (keptLines.length > 0 && totalBytes + bytes > COMPACT_TARGET_MAX_BYTES) break;
    keptLines.push(line);
    totalBytes += bytes;
  }
  keptLines.reverse();
  const body = keptLines.join("");
  const tmpPath = `${eventsPath}.recovery.${process.pid}`;
  writeFileSync(tmpPath, body, "utf8");
  renameSync(tmpPath, eventsPath);
  return { compacted: true, beforeBytes, afterBytes: totalBytes };
}

function checkpointWalIfLarge(dbPath: string, force = false): boolean {
  if (!existsSync(dbPath)) return false;
  const walPath = `${dbPath}-wal`;
  try {
    const walSize = existsSync(walPath) ? statSync(walPath).size : 0;
    if (!force && walSize < WAL_CHECKPOINT_THRESHOLD_BYTES) return false;
    const db = new DatabaseSyncConstructor(dbPath);
    try {
      db.exec("PRAGMA busy_timeout = 1000");
      db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    } finally {
      db.close();
    }
    return true;
  } catch {
    return false;
  }
}

function pruneOldFiles(dir: string, pattern: RegExp, keepCount: number): number {
  if (!existsSync(dir)) return 0;
  try {
    const entries = readdirSync(dir)
      .filter((name) => pattern.test(name))
      .map((name) => {
        const full = join(dir, name);
        try {
          return { full, mtime: statSync(full).mtimeMs };
        } catch {
          return null;
        }
      })
      .filter((entry): entry is { full: string; mtime: number } => entry !== null)
      .sort((a, b) => b.mtime - a.mtime);

    let removed = 0;
    for (const stale of entries.slice(Math.max(0, keepCount))) {
      try {
        rmSync(stale.full, { force: true });
        removed += 1;
      } catch {
        // Ignore locked log files
      }
    }
    return removed;
  } catch {
    return 0;
  }
}

/**
 * Runs a fast boot-time sanitation pass to recover oversized event logs, WAL files,
 * and stale trace files without discarding workspaces, sessions, or credentials.
 */
export function sanitizeRuntimeStateOnBoot(userDataDir: string, agentDir = agentHome()): RecoveryReport {
  const eventsRes = compactEventLogFile(join(agentDir, "ninide-events.jsonl"), false);
  let walsCheckpointed = 0;
  for (const dbPath of [
    join(agentDir, "ninide.sqlite"),
    join(agentDir, "ninide-settings.sqlite"),
    join(userDataDir, "ninide.sqlite"),
  ]) {
    if (checkpointWalIfLarge(dbPath, false)) walsCheckpointed += 1;
  }
  const staleTracesPruned = pruneOldFiles(join(userDataDir, "perf-trace"), /^perf-trace-.*\.jsonl$/, MAX_PERF_TRACES);
  const staleIncidentsPruned = pruneOldFiles(join(userDataDir, "logs", "incidents"), /^incident-.*\.json$/, MAX_INCIDENTS);

  return {
    eventsCompacted: eventsRes.compacted,
    eventsBytesBefore: eventsRes.beforeBytes,
    eventsBytesAfter: eventsRes.afterBytes,
    walsCheckpointed,
    staleTracesPruned,
    staleIncidentsPruned,
  };
}

/**
 * Performs an on-demand "Fresh Condition" cleanup of transient caches, bloated event logs,
 * WAL buffers, traces, and old incidents while keeping user projects, sessions, and settings safe.
 */
export function resetFreshRuntimeState(userDataDir: string, agentDir = agentHome()): RecoveryReport {
  const eventsRes = compactEventLogFile(join(agentDir, "ninide-events.jsonl"), true);
  let walsCheckpointed = 0;
  for (const dbPath of [
    join(agentDir, "ninide.sqlite"),
    join(agentDir, "ninide-settings.sqlite"),
    join(userDataDir, "ninide.sqlite"),
  ]) {
    if (checkpointWalIfLarge(dbPath, true)) walsCheckpointed += 1;
  }
  const staleTracesPruned = pruneOldFiles(join(userDataDir, "perf-trace"), /^perf-trace-.*\.jsonl$/, 2);
  const staleIncidentsPruned = pruneOldFiles(join(userDataDir, "logs", "incidents"), /^incident-.*\.json$/, 0);

  return {
    eventsCompacted: eventsRes.compacted,
    eventsBytesBefore: eventsRes.beforeBytes,
    eventsBytesAfter: eventsRes.afterBytes,
    walsCheckpointed,
    staleTracesPruned,
    staleIncidentsPruned,
  };
}

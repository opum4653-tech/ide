/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { relative, resolve } from "node:path";

interface FileLockEntry {
  sessionId: string;
  toolName: string;
  acquiredAt: number;
}

interface PeerEditEntry {
  sessionId: string;
  relPath: string;
  toolName: string;
  timestamp: number;
}

interface ProjectBoard {
  locks: Map<string, FileLockEntry>;
  recentEdits: PeerEditEntry[];
}

const LOCK_TTL_MS = 60_000;
const MAX_RECENT_EDITS = 25;
const boards = new Map<string, ProjectBoard>();

function normalizeCwd(cwd: string): string {
  return resolve(cwd).toLowerCase();
}

function normalizeFile(cwd: string, filePath: string): string {
  return resolve(cwd, filePath).toLowerCase();
}

function getBoard(cwd: string): ProjectBoard {
  const key = normalizeCwd(cwd);
  let board = boards.get(key);
  if (!board) {
    board = { locks: new Map(), recentEdits: [] };
    boards.set(key, board);
  }
  return board;
}

function pruneExpiredLocks(board: ProjectBoard, now: number): void {
  for (const [fileKey, entry] of board.locks) {
    if (now - entry.acquiredAt > LOCK_TTL_MS) {
      board.locks.delete(fileKey);
    }
  }
}

export function acquireProjectFileLocks(
  cwd: string,
  sessionId: string,
  filePaths: readonly string[],
  toolName: string,
): { ok: true } | { ok: false; conflicts: Array<{ file: string; holderSessionId: string; toolName: string }> } {
  if (!sessionId || filePaths.length === 0) return { ok: true };
  const now = Date.now();
  const board = getBoard(cwd);
  pruneExpiredLocks(board, now);

  const orderedKeys = [...new Set(filePaths.map((rawPath) => normalizeFile(cwd, rawPath)))].sort();
  const keyToRaw = new Map<string, string>();
  for (const rawPath of filePaths) {
    const k = normalizeFile(cwd, rawPath);
    if (!keyToRaw.has(k)) keyToRaw.set(k, rawPath);
  }

  const conflicts: Array<{ file: string; holderSessionId: string; toolName: string }> = [];
  for (const fileKey of orderedKeys) {
    const existing = board.locks.get(fileKey);
    if (existing && existing.sessionId !== sessionId) {
      const rawPath = keyToRaw.get(fileKey) ?? fileKey;
      conflicts.push({
        file: relative(cwd, resolve(cwd, rawPath)) || rawPath,
        holderSessionId: existing.sessionId,
        toolName: existing.toolName,
      });
    }
  }

  if (conflicts.length > 0) {
    return { ok: false, conflicts };
  }

  for (const fileKey of orderedKeys) {
    board.locks.set(fileKey, { sessionId, toolName, acquiredAt: now });
  }
  return { ok: true };
}

export function releaseProjectFileLocks(
  cwd: string,
  sessionId: string,
  filePaths?: readonly string[],
): void {
  if (!sessionId) return;
  const board = boards.get(normalizeCwd(cwd));
  if (!board) return;

  if (!filePaths || filePaths.length === 0) {
    for (const [fileKey, entry] of board.locks) {
      if (entry.sessionId === sessionId) {
        board.locks.delete(fileKey);
      }
    }
    return;
  }

  for (const rawPath of filePaths) {
    const fileKey = normalizeFile(cwd, rawPath);
    const existing = board.locks.get(fileKey);
    if (existing && existing.sessionId === sessionId) {
      board.locks.delete(fileKey);
    }
  }
}

export function recordPeerFileEdit(
  cwd: string,
  sessionId: string,
  filePath: string,
  toolName: string,
): void {
  if (!sessionId || !filePath) return;
  const board = getBoard(cwd);
  const relPath = (relative(cwd, resolve(cwd, filePath)) || filePath).replace(/\\/g, "/");
  board.recentEdits.push({
    sessionId,
    relPath,
    toolName,
    timestamp: Date.now(),
  });
  if (board.recentEdits.length > MAX_RECENT_EDITS) {
    board.recentEdits.splice(0, board.recentEdits.length - MAX_RECENT_EDITS);
  }
}

export function formatPeerActivityBlock(cwd: string, currentSessionId?: string): string {
  const board = boards.get(normalizeCwd(cwd));
  if (!board) return "";
  const now = Date.now();
  pruneExpiredLocks(board, now);

  const peerEdits = board.recentEdits.filter((e) => !currentSessionId || e.sessionId !== currentSessionId);
  const peerLocks = Array.from(board.locks.entries()).filter(
    ([, lock]) => !currentSessionId || lock.sessionId !== currentSessionId,
  );

  if (peerEdits.length === 0 && peerLocks.length === 0) return "";

  const lines: string[] = ["<projectPeerActivity>"];
  if (peerLocks.length > 0) {
    lines.push("Active file writes by other sessions on this project (do not overwrite):");
    for (const [fileKey, lock] of peerLocks.slice(0, 8)) {
      const rel = (relative(cwd, fileKey) || fileKey).replace(/\\/g, "/");
      lines.push(`- [LOCKED] ${rel} (session ${lock.sessionId.slice(0, 8)} via ${lock.toolName})`);
    }
  }
  if (peerEdits.length > 0) {
    const dedup = new Map<string, PeerEditEntry>();
    for (const entry of peerEdits) {
      dedup.set(`${entry.sessionId}:${entry.relPath}`, entry);
    }
    const latest = Array.from(dedup.values()).slice(-10);
    lines.push("Recent file edits by other sessions in this workspace (re-read before editing):");
    for (const item of latest) {
      lines.push(`- ${item.relPath} (by session ${item.sessionId.slice(0, 8)} via ${item.toolName})`);
    }
  }
  lines.push("</projectPeerActivity>");
  return lines.join("\n");
}

export function __resetProjectBlackboardForTest(): void {
  boards.clear();
}

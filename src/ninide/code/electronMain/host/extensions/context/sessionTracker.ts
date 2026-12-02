/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { relative } from "node:path";

export interface VerificationRecord {
  tool: string;
  target?: string;
  ok: boolean;
  summary?: string;
  at: number;
}

export interface FailureRecord {
  tool: string;
  summary: string;
  at: number;
}

interface WorkspaceWorkingMemory {
  editedFiles: Set<string>;
  verifications: VerificationRecord[];
  recentFailures: FailureRecord[];
}

const MAX_RECORDS = 12;
const memories = new Map<string, WorkspaceWorkingMemory>();

function bucket(cwd: string): WorkspaceWorkingMemory {
  const key = cwd || ".";
  let entry = memories.get(key);
  if (!entry) {
    entry = {
      editedFiles: new Set<string>(),
      verifications: [],
      recentFailures: [],
    };
    memories.set(key, entry);
  }
  return entry;
}

function normalizeDisplayPath(cwd: string, filePath: string): string {
  try {
    const rel = relative(cwd, filePath).replace(/\\/g, "/");
    return rel && !rel.startsWith("..") ? rel : filePath.replace(/\\/g, "/");
  } catch {
    return filePath.replace(/\\/g, "/");
  }
}

export function recordFileEdit(cwd: string, filePath: string): void {
  if (!filePath?.trim()) return;
  const mem = bucket(cwd);
  mem.editedFiles.add(normalizeDisplayPath(cwd, filePath.trim()));
}

export function recordVerification(cwd: string, record: Omit<VerificationRecord, "at">): void {
  const mem = bucket(cwd);
  mem.verifications.push({ ...record, at: Date.now() });
  if (mem.verifications.length > MAX_RECORDS) {
    mem.verifications.splice(0, mem.verifications.length - MAX_RECORDS);
  }
}

export function recordToolFailure(cwd: string, tool: string, summary: string): void {
  const mem = bucket(cwd);
  const clean = summary.trim().slice(0, 220);
  if (!clean) return;
  mem.recentFailures.push({ tool, summary: clean, at: Date.now() });
  if (mem.recentFailures.length > MAX_RECORDS) {
    mem.recentFailures.splice(0, mem.recentFailures.length - MAX_RECORDS);
  }
}

export function resetWorkingMemory(cwd?: string): void {
  if (!cwd) {
    memories.clear();
    return;
  }
  memories.delete(cwd);
}

export function getWorkingMemorySnapshot(cwd: string): {
  editedFiles: string[];
  verifications: VerificationRecord[];
  recentFailures: FailureRecord[];
} {
  const mem = memories.get(cwd || ".");
  if (!mem) {
    return { editedFiles: [], verifications: [], recentFailures: [] };
  }
  return {
    editedFiles: [...mem.editedFiles],
    verifications: [...mem.verifications],
    recentFailures: [...mem.recentFailures],
  };
}

export function formatWorkingMemoryBlock(cwd: string): string {
  const snap = getWorkingMemorySnapshot(cwd);
  if (
    snap.editedFiles.length === 0 &&
    snap.verifications.length === 0 &&
    snap.recentFailures.length === 0
  ) {
    return "";
  }
  const lines: string[] = ["<workingMemory>"];
  if (snap.editedFiles.length > 0) {
    lines.push("editedFilesThisSession:");
    for (const f of snap.editedFiles.slice(-15)) lines.push(`- ${f}`);
  }
  if (snap.verifications.length > 0) {
    lines.push("recentVerifications:");
    for (const v of snap.verifications.slice(-6)) {
      lines.push(`- ${v.tool}${v.target ? ` (${v.target})` : ""}: ${v.ok ? "PASS" : "FAIL"}${v.summary ? ` — ${v.summary}` : ""}`);
    }
  }
  if (snap.recentFailures.length > 0) {
    lines.push("recentErrorsToKeepInMind:");
    for (const f of snap.recentFailures.slice(-4)) {
      lines.push(`- ${f.tool}: ${f.summary}`);
    }
  }
  lines.push("</workingMemory>");
  return lines.join("\n");
}

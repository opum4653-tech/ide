/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { relative } from "node:path";

export interface VerificationRecord {
  tool: string;
  target?: string;
  ok: boolean;
  summary?: string;
  at: number;
  editSeq?: number;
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
  lastEditedAt?: number;
  editSeq: number;
  activeFocus?: string;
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
      editSeq: 0,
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
  mem.lastEditedAt = Date.now();
  mem.editSeq += 1;
}

export function recordVerification(cwd: string, record: Omit<VerificationRecord, "at" | "editSeq">): void {
  const mem = bucket(cwd);
  mem.verifications.push({ ...record, at: Date.now(), editSeq: mem.editSeq });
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

export function hydrateWorkingMemoryFromDurable(
  cwd: string,
  durable: {
    editedFiles?: readonly string[];
    verifications?: readonly VerificationRecord[];
    recentFailures?: readonly FailureRecord[];
  },
): void {
  const mem = bucket(cwd);
  for (const file of durable.editedFiles ?? []) {
    if (file.trim()) mem.editedFiles.add(normalizeDisplayPath(cwd, file.trim()));
  }
  if (mem.verifications.length === 0 && (durable.verifications?.length ?? 0) > 0) {
    mem.verifications.push(...(durable.verifications ?? []).slice(-MAX_RECORDS));
  }
  if (mem.recentFailures.length === 0 && (durable.recentFailures?.length ?? 0) > 0) {
    mem.recentFailures.push(...(durable.recentFailures ?? []).slice(-MAX_RECORDS));
  }
}

export function setWorkingMemoryFocus(cwd: string, focus: string | undefined): string {
  const mem = bucket(cwd);
  const clean = (focus ?? "").replace(/\s+/g, " ").trim().slice(0, 140);
  mem.activeFocus = clean || undefined;
  return clean;
}

export interface WorkingMemorySnapshot {
  editedFiles: string[];
  verifications: VerificationRecord[];
  recentFailures: FailureRecord[];
  lastEditedAt?: number;
  editSeq: number;
  activeFocus?: string;
}

export function getWorkingMemorySnapshot(cwd: string): WorkingMemorySnapshot {
  const mem = memories.get(cwd || ".");
  if (!mem) {
    return { editedFiles: [], verifications: [], recentFailures: [], editSeq: 0 };
  }
  return {
    editedFiles: [...mem.editedFiles],
    verifications: [...mem.verifications],
    recentFailures: [...mem.recentFailures],
    lastEditedAt: mem.lastEditedAt,
    editSeq: mem.editSeq,
    ...(mem.activeFocus ? { activeFocus: mem.activeFocus } : {}),
  };
}

export function isVerificationStale(
  snap: Pick<WorkingMemorySnapshot, "editedFiles" | "lastEditedAt" | "editSeq">,
  verification: VerificationRecord | undefined,
): boolean {
  if (!verification || snap.editedFiles.length === 0) return false;
  if (typeof verification.editSeq === "number" && verification.editSeq < snap.editSeq) {
    return true;
  }
  if (typeof snap.lastEditedAt === "number" && verification.at < snap.lastEditedAt) {
    return true;
  }
  return false;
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

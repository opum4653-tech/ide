/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { isAbsolute, join, resolve } from "node:path";

import { agentHome, defaultAgentWorkspace } from "@ninide/storage";

export type MemoryScope = "user" | "workspace";

export interface MemoryEntry {
  id: string;
  scope: MemoryScope;
   
  cwd?: string;
  title: string;
  body: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

interface MemoryFile {
  version: 1;
  entries: MemoryEntry[];
}

function storePath(): string {
  return join(agentHome(), "memory.json");
}

export function workspaceKey(cwd: string | undefined): string {
  const raw = cwd && cwd.trim() ? cwd.trim() : defaultAgentWorkspace();
  return resolve(isAbsolute(raw) ? raw : join(defaultAgentWorkspace(), raw));
}

function emptyFile(): MemoryFile {
  return { version: 1, entries: [] };
}

let writeQueue: Promise<void> = Promise.resolve();

async function readFile_(): Promise<MemoryFile> {
  let raw: string;
  try {
    raw = await readFile(storePath(), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptyFile();
    throw error;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<MemoryFile>;
    return { version: 1, entries: Array.isArray(parsed.entries) ? parsed.entries : [] };
  } catch (error) {
     
    const backup = `${storePath()}.corrupt-${Date.now()}`;
    await writeFile(backup, raw, { encoding: "utf8", mode: 0o600 }).catch(() => undefined);
    throw new Error(`memory store is corrupt; a copy was preserved at ${backup} (${String(error)})`);
  }
}

async function writeFileNow(file: MemoryFile): Promise<void> {
  const target = storePath();
  await mkdir(agentHome(), { recursive: true });
  const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(file, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  try {
    await rename(temporary, target);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}

async function mutate<T>(mutator: (file: MemoryFile) => T | Promise<T>): Promise<T> {
  const operation = writeQueue.then(async () => {
    const file = await readFile_();
    const result = await mutator(file);
    await writeFileNow(file);
    return result;
  });
  writeQueue = operation.then(() => undefined, () => undefined);
  return operation;
}

export interface MemoryQuery {
  scope?: MemoryScope;
  cwd?: string;
   
  query?: string;
  limit?: number;
}

export async function listMemories(query: MemoryQuery = {}): Promise<MemoryEntry[]> {
  const file = await readFile_();
  const cwd = query.cwd === undefined ? undefined : workspaceKey(query.cwd);
  const needle = query.query?.trim().toLowerCase() ?? "";
  const matched = file.entries.filter((entry) => {
    if (query.scope && entry.scope !== query.scope) return false;
     
    if (entry.scope === "workspace") {
      if (!cwd) return false;
      if (entry.cwd !== cwd) return false;
    }
    if (!needle) return true;
    return (
      entry.title.toLowerCase().includes(needle)
      || entry.body.toLowerCase().includes(needle)
      || entry.tags.some((tag) => tag.toLowerCase().includes(needle))
    );
  });
  const limit = Math.max(1, Math.min(500, Math.floor(query.limit ?? 100)));
   
  return matched
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit);
}

export interface MemoryDraft {
  scope?: MemoryScope;
  cwd?: string;
  title: string;
  body: string;
  tags?: string[];
}

export async function addMemory(draft: MemoryDraft): Promise<MemoryEntry> {
  const title = draft.title.trim();
  const body = draft.body.trim();
  if (!title) throw new Error("memory: title cannot be empty");
  const scope: MemoryScope = draft.scope === "workspace" ? "workspace" : "user";
  const now = new Date().toISOString();
  const entry: MemoryEntry = {
    id: `memory-${randomUUID().slice(0, 8)}`,
    scope,
    ...(scope === "workspace" ? { cwd: workspaceKey(draft.cwd) } : {}),
    title: title.slice(0, 200),
    body: body.slice(0, 20_000),
    tags: [...new Set((draft.tags ?? []).map((tag) => tag.trim()).filter(Boolean))].slice(0, 20),
    createdAt: now,
    updatedAt: now,
  };
  return mutate((file) => {
    file.entries.push(entry);
    return entry;
  });
}

export async function updateMemory(id: string, patch: { title?: string; body?: string; tags?: string[] }): Promise<MemoryEntry | null> {
  return mutate((file) => {
    const entry = file.entries.find((item) => item.id === id);
    if (!entry) return null;
    if (patch.title !== undefined) entry.title = patch.title.trim().slice(0, 200) || entry.title;
    if (patch.body !== undefined) entry.body = patch.body.slice(0, 20_000);
    if (patch.tags !== undefined) {
      entry.tags = [...new Set(patch.tags.map((tag) => tag.trim()).filter(Boolean))].slice(0, 20);
    }
    entry.updatedAt = new Date().toISOString();
    return entry;
  });
}

export async function deleteMemory(id: string): Promise<boolean> {
  return mutate((file) => {
    const before = file.entries.length;
    file.entries = file.entries.filter((entry) => entry.id !== id);
    return file.entries.length !== before;
  });
}

export async function recallMemories(query: MemoryQuery = {}): Promise<MemoryEntry[]> {
  const cwd = query.cwd === undefined ? undefined : workspaceKey(query.cwd);
  const needle = query.query?.trim().toLowerCase();
  if (!needle) return [];
  const file = await readFile_();
  return file.entries
    .filter((entry) => (entry.scope === "user" || (cwd && entry.cwd === cwd))
      && (entry.title.toLowerCase().includes(needle)
        || entry.body.toLowerCase().includes(needle)
        || entry.tags.some((tag) => tag.toLowerCase().includes(needle))))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, Math.max(1, Math.min(50, Math.floor(query.limit ?? 20))));
}

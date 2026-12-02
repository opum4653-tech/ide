/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

function normalizeTrustPath(cwd: string): string {
  const resolved = resolve(cwd);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

export interface FolderTrustEntry {
  cwd: string;
  trusted: boolean;
  decidedAt: string;
}

export interface FolderTrustStore {
  list(): FolderTrustEntry[];
  isTrusted(cwd: string): boolean;
  grant(cwd: string): FolderTrustEntry;
  revoke(cwd: string): FolderTrustEntry;
  respond(cwd: string, trusted: boolean): FolderTrustEntry;
}

interface FolderTrustState {
  version: 1;
  entries: FolderTrustEntry[];
}

export class JsonFolderTrustStore implements FolderTrustStore {
  private entries: Map<string, FolderTrustEntry> = new Map();

  constructor(private readonly path: string) {
    this.load();
  }

  private load(): void {
    try {
      const raw = readFileSync(this.path, "utf8");
      const parsed = JSON.parse(raw) as Partial<FolderTrustState>;
      if (parsed.version !== 1 || !Array.isArray(parsed.entries)) return;
      for (const entry of parsed.entries) {
        if (entry && typeof entry === "object" && typeof entry.cwd === "string" && typeof entry.trusted === "boolean") {
          const normalized = resolve(entry.cwd);
          this.entries.set(normalizeTrustPath(normalized), {
            cwd: normalized,
            trusted: entry.trusted,
            decidedAt: typeof entry.decidedAt === "string" ? entry.decidedAt : new Date().toISOString(),
          });
        }
      }
    } catch {
       
    }
  }

  private persist(): void {
    try {
      mkdirSync(dirname(this.path), { recursive: true });
      const state: FolderTrustState = { version: 1, entries: [...this.entries.values()] };
      writeFileSync(this.path, `${JSON.stringify(state)}\n`, "utf8");
    } catch {
       
    }
  }

  list(): FolderTrustEntry[] {
    return [...this.entries.values()];
  }

  isTrusted(cwd: string): boolean {
    let cursor = resolve(cwd);
    for (;;) {
      const entry = this.entries.get(normalizeTrustPath(cursor));
      if (entry !== undefined) return entry.trusted === true;
      const parent = dirname(cursor);
      if (parent === cursor) break;
      cursor = parent;
    }
    return false;
  }

  grant(cwd: string): FolderTrustEntry {
    const normalized = resolve(cwd);
    const entry: FolderTrustEntry = { cwd: normalized, trusted: true, decidedAt: new Date().toISOString() };
    this.entries.set(normalizeTrustPath(normalized), entry);
    this.persist();
    return entry;
  }

  revoke(cwd: string): FolderTrustEntry {
    const normalized = resolve(cwd);
    const entry: FolderTrustEntry = { cwd: normalized, trusted: false, decidedAt: new Date().toISOString() };
    this.entries.set(normalizeTrustPath(normalized), entry);
    this.persist();
    return entry;
  }

  respond(cwd: string, trusted: boolean): FolderTrustEntry {
    return trusted ? this.grant(cwd) : this.revoke(cwd);
  }
}

let store: FolderTrustStore | null = null;
let fallbackPath: string | null = null;

export function mountFolderTrust(options: { storagePath: string }): FolderTrustStore {
  fallbackPath = options.storagePath;
  store = new JsonFolderTrustStore(options.storagePath);
  return store;
}

export function getFolderTrustStore(): FolderTrustStore | null {
  if (!store && fallbackPath) store = new JsonFolderTrustStore(fallbackPath);
  return store;
}

export function setFolderTrustStore(instance: FolderTrustStore): void {
  store = instance;
}

export const folderTrustHandlers = {
  list: () => getFolderTrustStore()?.list() ?? [],
  isTrusted: (cwd: string) => getFolderTrustStore()?.isTrusted(cwd) ?? false,
  grant: (cwd: string) => {
    const store = getFolderTrustStore();
    if (!store) throw new Error("folder trust store is not mounted");
    return store.grant(cwd);
  },
  revoke: (cwd: string) => {
    const store = getFolderTrustStore();
    if (!store) throw new Error("folder trust store is not mounted");
    return store.revoke(cwd);
  },
  respond: (cwd: string, trusted: boolean) => {
    const store = getFolderTrustStore();
    if (!store) throw new Error("folder trust store is not mounted");
    return store.respond(cwd, trusted);
  },
};

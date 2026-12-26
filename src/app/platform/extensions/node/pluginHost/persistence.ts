/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { agentPath } from "@app/storage";
import type { PluginPatch } from "../../common/pluginHost/index";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export interface PluginStateOverride {
   
  disabled?: boolean;
   
  enabled?: boolean;
   
  config?: unknown;
}

export interface PluginStateSnapshot {
   
  updatedAt: string;
   
  overrides: Record<string, PluginStateOverride>;
   
  ninsorAgentExtensions?: Record<string, PluginStateOverride>;
   
  commit?: PluginCommitMarker;
}

export interface PluginCommitMarker {
  generation: number;
  transactionId: string;
  kind: string;
  target: string;
  committedAt: string;
  rolledBack?: boolean;
  receipts?: Record<string, {
    surface: string;
    preparedAt: string;
    details?: Record<string, unknown>;
  }>;
}

export interface PluginStateStore {
  read(): Promise<PluginStateSnapshot | null>;
  write(snapshot: PluginStateSnapshot): Promise<void>;
   
  composePatches(): Promise<PluginPatch[][]>;
   
  patch(id: string, override: PluginStateOverride): Promise<PluginStateSnapshot>;
  patchNinsorExtension(id: string, override: PluginStateOverride): Promise<PluginStateSnapshot>;
   
  reset(id: string): Promise<PluginStateSnapshot>;
  resetNinsorExtension(id: string): Promise<PluginStateSnapshot>;
}

export interface PluginStateStoreOptions {
   
  path?: string;
   
  read?: () => Promise<PluginStateSnapshot | null>;
  write?: (snapshot: PluginStateSnapshot) => Promise<void>;
   
  now?: () => string;
}

function defaultPath(): string {
  return agentPath("app-plugins.json");
}

function defaultRead(path: string): () => Promise<PluginStateSnapshot | null> {
  return async () => {
    try {
      const raw = await readFile(path, "utf-8");
      const parsed = JSON.parse(raw) as PluginStateSnapshot;
      if (!parsed || typeof parsed !== "object" || !parsed.overrides) return null;
      return parsed;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  };
}

function defaultWrite(path: string): (snapshot: PluginStateSnapshot) => Promise<void> {
  return async (snapshot) => {
    await mkdir(dirname(path), { recursive: true });
    const tmp = `${path}.tmp`;
    await writeFile(tmp, JSON.stringify(snapshot, null, 2), "utf-8");
    await rename(tmp, path);
  };
}

export function createPluginStateStore(options: PluginStateStoreOptions = {}): PluginStateStore {
  const path = options.path ?? defaultPath();
  const read = options.read ?? defaultRead(path);
  const write = options.write ?? defaultWrite(path);
  const now = options.now ?? (() => new Date().toISOString());

  async function load(): Promise<PluginStateSnapshot> {
    const existing = await read();
    if (existing && existing.overrides) return existing;
    return { updatedAt: now(), overrides: {}, ninsorAgentExtensions: {} };
  }

  return {
    async read() {
      return read();
    },
    async write(snapshot) {
      await write({ ...snapshot, updatedAt: now() });
    },
    async composePatches() {
      const snapshot = await load();
      const patches: PluginPatch[] = [];
      for (const [id, override] of Object.entries(snapshot.overrides)) {
        const patch: PluginPatch = { id };
        if (override.disabled !== undefined) patch.disabled = override.disabled;
        if (override.config !== undefined) patch.config = override.config;
        if (Object.keys(patch).length > 1) patches.push(patch);
      }
      return patches.length ? [patches] : [];
    },
    async patch(id, override) {
      const snapshot = await load();
      const next: PluginStateSnapshot = {
        updatedAt: now(),
        overrides: { ...snapshot.overrides, [id]: { ...snapshot.overrides[id], ...override } },
        ninsorAgentExtensions: snapshot.ninsorAgentExtensions,
        commit: snapshot.commit,
      };
      await write(next);
      return next;
    },
    async patchNinsorExtension(id, override) {
      const snapshot = await load();
      const next: PluginStateSnapshot = {
        updatedAt: now(),
        overrides: snapshot.overrides,
        ninsorAgentExtensions: { ...(snapshot.ninsorAgentExtensions ?? {}), [id]: { ...snapshot.ninsorAgentExtensions?.[id], ...override } },
        commit: snapshot.commit,
      };
      await write(next);
      return next;
    },
    async reset(id) {
      const snapshot = await load();
      const overrides = { ...snapshot.overrides };
      delete overrides[id];
      const next: PluginStateSnapshot = { updatedAt: now(), overrides };
      next.ninsorAgentExtensions = snapshot.ninsorAgentExtensions;
      next.commit = snapshot.commit;
      await write(next);
      return next;
    },
    async resetNinsorExtension(id) {
      const snapshot = await load();
      const ninsorAgentExtensions = { ...(snapshot.ninsorAgentExtensions ?? {}) };
      delete ninsorAgentExtensions[id];
      const next: PluginStateSnapshot = { updatedAt: now(), overrides: snapshot.overrides, ninsorAgentExtensions, commit: snapshot.commit };
      await write(next);
      return next;
    },
  };
}

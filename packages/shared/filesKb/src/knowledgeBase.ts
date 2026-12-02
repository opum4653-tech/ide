/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface KbEntry {
  id: string;
  title: string;
   
  snippet?: string;
   
  source?: string;
   
  url?: string;
}

export interface KbProvider {
  id: string;
   
  label: string;
   
  isEnabled(): boolean;

  list(query?: string): KbEntry[] | Promise<KbEntry[]>;

  rebuild?(): Promise<number | void>;

  getStats?(): KbIndexStats | Promise<KbIndexStats>;
}

interface KbRegistry {
  providers: KbProvider[];
}

const registry: KbRegistry = { providers: [] };

export function registerKbProvider(p: KbProvider): void {
  if (registry.providers.some((x) => x.id === p.id)) return;
  registry.providers.push(p);
}

export function unregisterKbProvider(id: string): boolean {
  const before = registry.providers.length;
  registry.providers = registry.providers.filter((p) => p.id !== id);
  const removed = registry.providers.length < before;
  if (removed) delete statsById[id];
  return removed;
}

export async function rebuildAllKbProviders(): Promise<Array<{ id: string; count: number | undefined }>> {
  const out: Array<{ id: string; count: number | undefined }> = [];
  for (const p of registry.providers) {
    if (!p.isEnabled() || !p.rebuild) continue;
    try {
      const count = await p.rebuild();
      const c = typeof count === "number" ? count : undefined;
      out.push({ id: p.id, count: c });
      recordIndexStats(p.id, c);
    } catch {
       
    }
  }
  return out;
}

export interface KbIndexStats {
   
  fileCount?: number;
   
  lastRebuiltAt?: number;
}

const statsById: Record<string, KbIndexStats> = {};

export function recordIndexStats(id: string, fileCount: number | undefined, ts: number = Date.now()): void {
  statsById[id] = { fileCount, lastRebuiltAt: ts };
}

export function getIndexStats(id: string): KbIndexStats {
  return statsById[id] ?? {};
}

export function getAllIndexStats(): Record<string, KbIndexStats> {
  const out: Record<string, KbIndexStats> = {};
  for (const p of registry.providers) {
    if (p.isEnabled() && statsById[p.id]) out[p.id] = statsById[p.id];
  }
  return out;
}

export function clearIndexStats(): void {
  for (const k of Object.keys(statsById)) delete statsById[k];
}

export function resetKbRegistry(): void {
  registry.providers = [];
  for (const k of Object.keys(statsById)) delete statsById[k];
}

export function listKbProviders(): Array<{ id: string; label: string }> {
  return registry.providers.filter((p) => p.isEnabled()).map((p) => ({ id: p.id, label: p.label }));
}

export async function listKbProvidersWithStats(): Promise<
  Array<{ id: string; label: string; stats: KbIndexStats }>
> {
  const out: Array<{ id: string; label: string; stats: KbIndexStats }> = [];
  for (const p of registry.providers) {
    if (!p.isEnabled()) continue;
    let stats: KbIndexStats = getIndexStats(p.id);
    if (p.getStats) {
      try {
        const s = await p.getStats();
        stats = { ...stats, ...s };
      } catch {
         
      }
    }
    out.push({ id: p.id, label: p.label, stats });
  }
  return out;
}

export async function searchKb(query: string): Promise<KbEntry[]> {
  const out: KbEntry[] = [];
  for (const p of registry.providers) {
    if (!p.isEnabled()) continue;
    try {
      const list = await p.list(query);
      for (const e of list) {
        out.push({ ...e, source: e.source || p.id });
      }
    } catch {
       
    }
  }
  return out;
}

export async function kbStats(): Promise<{ providers: number; entries: number }> {
  const enabled = registry.providers.filter((p) => p.isEnabled());
  let entries = 0;
  for (const p of enabled) {
    try {
      const list = await p.list();
      entries += list.length;
    } catch {
       
    }
  }
  return { providers: enabled.length, entries };
}

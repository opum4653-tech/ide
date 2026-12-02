/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isPiPackageInstalled } from "./piPackageInstalled";

export interface MemoryHit {
  id: string;
  title: string;
  body: string;
  tags: string[];
  source: "fts" | "semantic" | "both";
  score: number;
}

export interface SemanticRecallAdapter {
   
  readonly kind: string;

  recall(query: string, options?: { limit?: number }): Promise<
    Array<{ id: string; score: number; title?: string; body?: string }>
  >;
}

export interface MemoryBridgeConfig {
   
  limit?: number;
   
  enabled?: boolean;
}

const DEFAULT_LIMIT = 20;
const ENV_FLAG = "NINIDE_MEMORY_BRIDGE";

export function isMemoryBridgeActive(config?: MemoryBridgeConfig): boolean {
  if (config?.enabled === true) {
    return isAnyPiMemoryPackageInstalled();
  }
  if (process.env[ENV_FLAG] !== "1") return false;
  return isAnyPiMemoryPackageInstalled();
}

function isAnyPiMemoryPackageInstalled(): boolean {
  return (
    isPiPackageInstalled("pi-memory") ||
    isPiPackageInstalled("@amaster.ai/pi-memory-mem0") ||
    isPiPackageInstalled("pi-hermes-memory") ||
    isPiPackageInstalled("@remnic/plugin-pi")
  );
}

export function mergeMemoryHits(
  ftsHits: Array<Omit<MemoryHit, "source">>,
  semanticHits: Array<Omit<MemoryHit, "source">>,
  limit: number,
): MemoryHit[] {
  const byId = new Map<string, MemoryHit>();
  for (const hit of ftsHits) {
    byId.set(hit.id, { ...hit, source: "fts" });
  }
  for (const hit of semanticHits) {
    const existing = byId.get(hit.id);
    if (existing) {
      byId.set(hit.id, {
        ...existing,
        body: hit.body && existing.body ? `${existing.body}\n---\n${hit.body}` : existing.body || hit.body,
        score: Math.max(existing.score, hit.score),
        source: "both",
      });
    } else {
      byId.set(hit.id, { ...hit, source: "semantic" });
    }
  }
  return [...byId.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

export async function bridgeMemorySearch(
  query: string,
  ftsHits: Array<Omit<MemoryHit, "source">>,
  adapter: SemanticRecallAdapter | undefined,
  config: MemoryBridgeConfig = {},
): Promise<MemoryHit[]> {
  const limit = config.limit ?? DEFAULT_LIMIT;
  if (!adapter || !isMemoryBridgeActive(config)) {
    return ftsHits.slice(0, limit).map((hit) => ({ ...hit, source: "fts" as const }));
  }
  let semantic: Array<Omit<MemoryHit, "source">> = [];
  try {
    semantic = (await adapter.recall(query, { limit })) as Array<Omit<MemoryHit, "source">>;
  } catch {
     
    return ftsHits.slice(0, limit).map((hit) => ({ ...hit, source: "fts" as const }));
  }
  return mergeMemoryHits(ftsHits, semantic, limit);
}

export const MEMORY_BRIDGE_KIND = "ninide.memory-bridge";
export const MEMORY_BRIDGE_ENV_FLAG = ENV_FLAG;

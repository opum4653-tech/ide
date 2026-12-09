/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from ByteDance DeerFlow (`deerflow/agents/task_continuity/archive.py`):
 *  Copyright (c) 2025 ByteDance Ltd. and/or its affiliates — MIT License.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from "node:crypto";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { scrubSecretsFromText } from "../../tools/guard/secretScrubber";

export const HISTORY_READ_PAGE_CHARS = 4000;
export const HISTORY_EXCERPT_CHARS = 600;
export const HISTORY_SEARCH_LIMIT = 8;

export type HistoryRole = "user" | "assistant" | "tool";

export interface ArchivedHistoryEntry {
  sourceId: string;
  role: HistoryRole;
  text: string;
  timestamp: number;
  seq: number;
}

export interface HistorySearchHit {
  sourceId: string;
  role: HistoryRole;
  excerpt: string;
  excerptStart: number;
  excerptEnd: number;
  excerptMatch: boolean;
  score: number;
  timestamp: number;
}

function extractMessageText(message: AgentMessage): string {
  const m = message as { content?: unknown };
  if (typeof m.content === "string") return m.content;
  if (!Array.isArray(m.content)) return "";
  return m.content
    .map((part) => {
      if (!part || typeof part !== "object") return "";
      const p = part as { type?: unknown; text?: unknown; content?: unknown };
      if (typeof p.text === "string") return p.text;
      if (typeof p.content === "string") return p.content;
      return "";
    })
    .filter(Boolean)
    .join("\n");
}

function normalizeRole(role: unknown): HistoryRole {
  if (role === "assistant" || role === "model") return "assistant";
  if (role === "tool" || role === "toolResult") return "tool";
  return "user";
}

function makeSourceId(role: HistoryRole, seq: number, text: string): string {
  const hash = createHash("sha1").update(`${role}:${seq}:${text.slice(0, 256)}`).digest("hex").slice(0, 10);
  return `src_${seq}_${hash}`;
}

export class HistoryArchiveStore {
  private readonly threads = new Map<string, ArchivedHistoryEntry[]>();
  private readonly threadLastAccess = new Map<string, number>();
  private readonly maxEntriesPerThread = 600;
  private readonly maxThreads = 48;

  private touchThread(threadId: string): void {
    this.threadLastAccess.set(threadId, Date.now());
    if (this.threads.size > this.maxThreads) {
      let oldestId: string | null = null;
      let oldestTs = Infinity;
      for (const [id, ts] of this.threadLastAccess.entries()) {
        if (id !== threadId && ts < oldestTs) {
          oldestTs = ts;
          oldestId = id;
        }
      }
      if (oldestId) {
        this.threads.delete(oldestId);
        this.threadLastAccess.delete(oldestId);
      }
    }
  }

  recordMessages(threadId: string, messages: readonly AgentMessage[]): void {
    const list = this.threads.get(threadId) ?? [];
    const seen = new Set(list.map((e) => e.sourceId));
    for (const msg of messages) {
      const rawText = extractMessageText(msg).trim();
      if (!rawText) continue;
      const text = scrubSecretsFromText(rawText).text;
      const role = normalizeRole((msg as { role?: unknown }).role);
      const seq = list.length + 1;
      const ts = Number((msg as { timestamp?: unknown }).timestamp ?? Date.now()) || Date.now();
      const sourceId = makeSourceId(role, seq, text);
      if (seen.has(sourceId)) continue;
      // Deduplicate exact trailing duplicate text of same role
      const prev = list[list.length - 1];
      if (prev && prev.role === role && prev.text === text) continue;
      seen.add(sourceId);
      list.push({ sourceId, role, text, timestamp: ts, seq });
    }
    if (list.length > this.maxEntriesPerThread) {
      list.splice(0, list.length - this.maxEntriesPerThread);
    }
    this.threads.set(threadId, list);
    this.touchThread(threadId);
  }

  clearThread(threadId: string): void {
    this.threads.delete(threadId);
    this.threadLastAccess.delete(threadId);
  }

  dispose(): void {
    this.threads.clear();
    this.threadLastAccess.clear();
  }

  search(
    threadId: string,
    query: string,
    options: { role?: HistoryRole; order?: "relevance" | "latest"; limit?: number } = {},
  ): HistorySearchHit[] {
    const entries = this.threads.get(threadId) ?? [];
    const terms = query
      .toLowerCase()
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2);
    const limit = Math.min(options.limit ?? HISTORY_SEARCH_LIMIT, 20);

    const hits: HistorySearchHit[] = [];
    for (const entry of entries) {
      if (options.role && entry.role !== options.role) continue;
      const lower = entry.text.toLowerCase();
      let score = 0;
      let firstMatch = -1;
      for (const term of terms) {
        const idx = lower.indexOf(term);
        if (idx >= 0) {
          score += 1;
          if (firstMatch < 0 || idx < firstMatch) firstMatch = idx;
        }
      }
      if (terms.length > 0 && score === 0) continue;

      const excerptMatch = firstMatch >= 0;
      const half = Math.floor(HISTORY_EXCERPT_CHARS / 2);
      const excerptStart = excerptMatch ? Math.max(0, firstMatch - half) : 0;
      const excerptEnd = Math.min(entry.text.length, excerptStart + HISTORY_EXCERPT_CHARS);
      hits.push({
        sourceId: entry.sourceId,
        role: entry.role,
        excerpt: entry.text.slice(excerptStart, excerptEnd),
        excerptStart,
        excerptEnd,
        excerptMatch,
        score,
        timestamp: entry.timestamp,
      });
    }

    if (options.order === "latest") {
      hits.sort((a, b) => b.timestamp - a.timestamp);
    } else {
      hits.sort((a, b) => b.score - a.score || b.timestamp - a.timestamp);
    }
    return hits.slice(0, limit);
  }

  readSource(
    threadId: string,
    sourceId: string,
    offset = 0,
  ): { found: true; sourceId: string; role: HistoryRole; text: string; nextOffset: number | null; totalLength: number } | { found: false } {
    const entries = this.threads.get(threadId) ?? [];
    const found = entries.find((e) => e.sourceId === sourceId);
    if (!found || offset < 0) return { found: false };
    const slice = found.text.slice(offset, offset + HISTORY_READ_PAGE_CHARS);
    const nextOffset = offset + HISTORY_READ_PAGE_CHARS < found.text.length ? offset + HISTORY_READ_PAGE_CHARS : null;
    return {
      found: true,
      sourceId: found.sourceId,
      role: found.role,
      text: slice,
      nextOffset,
      totalLength: found.text.length,
    };
  }
}

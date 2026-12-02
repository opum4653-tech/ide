/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface EditorMentionItem {
  id: string;
  label: string;
   
  detail?: string;
  group?: string;
  kind?: "file" | "folder" | "agent" | "skill" | "symbol" | "other";
   
  keywords?: string[];
}

export interface MentionTrigger {
  from: number;
  to: number;
  query: string;
}

export function detectMentionTrigger(
  textBeforeCursor: string,
  trigger = "@",
): MentionTrigger | null {
  const escaped = trigger.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`(^|[\\s(\\[])${escaped}([^\\s${escaped}]*)$`);
  const match = pattern.exec(textBeforeCursor);
  if (!match) return null;
  const query = match[2];
  const from = textBeforeCursor.length - query.length - trigger.length;
  return { from, to: textBeforeCursor.length, query };
}

export function filterMentionItems(
  items: readonly EditorMentionItem[],
  query: string,
  limit = 20,
): EditorMentionItem[] {
  const q = query.trim().toLowerCase();
  if (q.length === 0) return items.slice(0, limit);

  const scored: Array<{ item: EditorMentionItem; score: number }> = [];
  for (const item of items) {
    const label = item.label.toLowerCase();
    const detail = (item.detail ?? "").toLowerCase();
    const keywords = (item.keywords ?? []).map((keyword) => keyword.toLowerCase());
    let score = 0;
    if (label === q) score = 100;
    else if (label.startsWith(q)) score = 80;
    else if (label.includes(q)) score = 60;
    else if (keywords.some((keyword) => keyword.startsWith(q))) score = 50;
    else if (detail.includes(q)) score = 30;
    if (score > 0) scored.push({ item, score });
  }
  return scored
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => b.entry.score - a.entry.score || a.index - b.index)
    .slice(0, limit)
    .map(({ entry }) => entry.item);
}

export function isMentionItem(value: unknown): value is EditorMentionItem {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<EditorMentionItem>;
  return typeof item.id === "string" && typeof item.label === "string";
}

export interface EditorMentionSource {
   
  id: string;
   
  label?: string;
   
  items?: readonly EditorMentionItem[];
   
  getItems?: (query: string) => EditorMentionItem[] | Promise<EditorMentionItem[]>;
}

export async function gatherMentionItems(
  sources: readonly (EditorMentionSource | undefined | null)[] | undefined,
  query: string,
  limit = 20,
): Promise<EditorMentionItem[]> {
  if (!sources || sources.length === 0) return [];
  const collected: EditorMentionItem[] = [];
  const seen = new Set<string>();
  for (const source of sources) {
    if (!source || typeof source !== "object") continue;
    let items: readonly EditorMentionItem[] | undefined;
    try {
      if (typeof source.getItems === "function") {
        items = (await source.getItems(query)) ?? [];
      } else if (Array.isArray(source.items)) {
        items = filterMentionItems(source.items.filter(isMentionItem), query, limit);
      }
    } catch {
      continue;
    }
    for (const item of items ?? []) {
      if (!isMentionItem(item)) continue;
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      collected.push(item);
      if (collected.length >= limit) return collected;
    }
  }
  return collected;
}

export function mentionToMarkdown(item: Pick<EditorMentionItem, "label">): string {
  return `@${item.label}`;
}

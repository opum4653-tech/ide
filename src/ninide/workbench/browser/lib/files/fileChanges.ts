/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ChatMessage } from "@ninide/ui-state/session-store";
import type { DiffContent } from "@ninide/shared-types";
import { extOf } from "@ninide/platform/files/drop-utils";
import {
  computeUnifiedDiff,
  parsePatchToDiffLines,
  summarizeDiff,
} from "@ninide/platform/files/unified-diff";

export interface FileChange {
   
  path: string;
   
  name: string;
   
  added: number;
   
  removed: number;
   
  ext: string;
   
  edits: number;

  toolCallIds: string[];
}

export interface FileChangesSummary {
   
  files: FileChange[];
   
  totalFiles: number;
   
  totalAdded: number;
   
  totalRemoved: number;
}

function diffLineStats(diff: DiffContent["diff"]): { added: number; removed: number } {
  if (typeof diff.added === "number" && typeof diff.removed === "number") {
    return { added: Math.max(0, diff.added), removed: Math.max(0, diff.removed) };
  }
  if (typeof diff.patch === "string" && diff.patch.trim()) {
    const parsed = summarizeDiff(parsePatchToDiffLines(diff.patch));
    if (parsed.added > 0 || parsed.removed > 0) {
      return { added: parsed.added, removed: parsed.removed };
    }
  }
  if (diff.hunks && diff.hunks.length > 0) {
    let added = 0;
    let removed = 0;
    for (const h of diff.hunks) {
      if (Array.isArray(h.lines) && h.lines.length > 0) {
        for (const l of h.lines) {
          if (l.kind === "add") added += 1;
          else if (l.kind === "del") removed += 1;
        }
      } else {
        added += h.new.lines.length;
        removed += h.old.lines.length;
      }
    }
    return { added, removed };
  }

  const oldText = diff.old ?? "";
  const newText = diff.new ?? "";
  if (!oldText) {
    return { added: newText ? newText.replace(/\r\n/g, "\n").split("\n").length : 0, removed: 0 };
  }
  if (!newText) {
    return { added: 0, removed: oldText.replace(/\r\n/g, "\n").split("\n").length };
  }
  if (oldText.length + newText.length <= 160_000) {
    const summary = summarizeDiff(computeUnifiedDiff(oldText, newText, 0));
    return { added: summary.added, removed: summary.removed };
  }
  const oldLines = oldText.split("\n").length;
  const newLines = newText.split("\n").length;
  return { added: Math.max(0, newLines - oldLines), removed: Math.max(0, oldLines - newLines) };
}

function basename(path: string): string {
  const slash = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return slash >= 0 ? path.slice(slash + 1) : path;
}

export function aggregateFileChanges(messages: ChatMessage[]): FileChangesSummary {
  const byPath = new Map<string, FileChange>();
  for (const m of messages) {
    for (const p of m.parts) {
      if (p.kind !== "tool_call") continue;
      for (const c of p.toolCall.content ?? []) {
        if (c.type !== "diff") continue;
        const path = c.diff.path || "(unknown)";
        const { added, removed } = diffLineStats(c.diff);
        const existing = byPath.get(path);
        const tcId = p.toolCall.toolCallId;
        if (existing) {
          existing.added += added;
          existing.removed += removed;
          existing.edits += 1;
          if (tcId && !existing.toolCallIds.includes(tcId)) {
            existing.toolCallIds.push(tcId);
          }
        } else {
          byPath.set(path, {
            path,
            name: basename(path),
            added,
            removed,
            ext: extOf(path),
            edits: 1,
            toolCallIds: tcId ? [tcId] : [],
          });
        }
      }
    }
  }
  const files = [...byPath.values()];
  const totalAdded = files.reduce((s, f) => s + f.added, 0);
  const totalRemoved = files.reduce((s, f) => s + f.removed, 0);
  return { files, totalFiles: files.length, totalAdded, totalRemoved };
}

export function changeStatus(change: FileChange): "added" | "removed" | "mixed" {
  if (change.added > 0 && change.removed === 0) return "added";
  if (change.added === 0 && change.removed > 0) return "removed";
  return "mixed";
}

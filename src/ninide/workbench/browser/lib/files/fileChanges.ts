/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ChatMessage } from "@ninide/ui-state/session-store";
import type { DiffContent } from "@ninide/shared-types";
import { extOf } from "@ninide/platform/files/drop-utils";

export interface FileChange {
   
  path: string;
   
  name: string;
   
  added: number;
   
  removed: number;
   
  ext: string;
   
  edits: number;
}

export interface FileChangesSummary {
   
  files: FileChange[];
   
  totalFiles: number;
   
  totalAdded: number;
   
  totalRemoved: number;
}

function diffLineStats(diff: DiffContent["diff"]): { added: number; removed: number } {
  if (diff.hunks && diff.hunks.length > 0) {
    let added = 0;
    let removed = 0;
    for (const h of diff.hunks) {
      added += h.new.lines.length;
      removed += h.old.lines.length;
    }
    return { added, removed };
  }
   
  const oldLines = diff.old ? diff.old.split("\n").length : 0;
  const newLines = diff.new ? diff.new.split("\n").length : 0;
  return { added: newLines, removed: oldLines };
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
        if (existing) {
          existing.added += added;
          existing.removed += removed;
          existing.edits += 1;
        } else {
          byPath.set(path, {
            path,
            name: basename(path),
            added,
            removed,
            ext: extOf(path),
            edits: 1,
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

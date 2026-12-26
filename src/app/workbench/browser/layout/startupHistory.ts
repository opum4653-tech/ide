/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { WorkspaceInfo } from "@app/contract/ninsorAgentClient";

export interface RecentProjectItem {
  cwd: string;
  title: string;
  lastOpenedAt: number;
}

export function deriveProjectName(cwd: string): string {
  const parts = cwd.replace(/[\\/]+$/u, "").split(/[\\/]/u).filter(Boolean);
  return parts[parts.length - 1] ?? cwd;
}

function normalizePathKey(cwd: string): string {
  return cwd.replace(/[\\/]+$/u, "").toLowerCase();
}

export function mergeRecentProjects(
  workspaces: readonly WorkspaceInfo[],
  limit = 6,
): RecentProjectItem[] {
  const seen = new Set<string>();
  const list: RecentProjectItem[] = [];
  for (const ws of workspaces) {
    if (!ws.cwd) continue;
    const key = normalizePathKey(ws.cwd);
    if (seen.has(key)) continue;
    seen.add(key);
    const ts = ws.updatedAt ? Date.parse(ws.updatedAt) : 0;
    list.push({
      cwd: ws.cwd,
      title: ws.title?.trim() || deriveProjectName(ws.cwd),
      lastOpenedAt: Number.isFinite(ts) ? ts : 0,
    });
    if (list.length >= limit) break;
  }
  return list;
}

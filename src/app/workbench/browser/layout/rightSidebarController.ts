/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { invoke } from "@app/platform/electronApi";

export type RightToolTab = "files" | "symbols" | "plan" | "tasks" | "changes" | "browser";

export interface RightToolMenuItem {
  id: string;
  label: string;
  disabled?: boolean;
  separatorBefore?: boolean;
  onSelect: () => void;
}

export interface RightToolMeta {
  id: RightToolTab;
  label: string;
  title: string;
}

export const RIGHT_TOOL_LIST: readonly RightToolMeta[] = [
  { id: "files", label: "File tree", title: "Browse project file tree" },
  { id: "symbols", label: "Symbols", title: "PageRank RepoMap & code symbols" },
  { id: "plan", label: "Plan", title: "Execution plan" },
  { id: "tasks", label: "Tasks", title: "Subagents, tasks & worktrees" },
  { id: "changes", label: "File changes", title: "Git source control & checkpoints" },
  { id: "browser", label: "Browser", title: "Built-in browser" },
];

export interface GitStatusEntryView {
  x: string;
  y: string;
  path: string;
}

export interface GitStatusView {
  isRepo: boolean;
  branch: string;
  entries: GitStatusEntryView[];
}

export function getRightToolLabel(tab: RightToolTab): string {
  return RIGHT_TOOL_LIST.find((item) => item.id === tab)?.label ?? "Workspace tools";
}

export async function fetchWorkspaceGitStatus(cwd?: string): Promise<GitStatusView | null> {
  if (!cwd) return null;
  try {
    return await invoke<GitStatusView>("git:status", { cwd });
  } catch {
    return null;
  }
}

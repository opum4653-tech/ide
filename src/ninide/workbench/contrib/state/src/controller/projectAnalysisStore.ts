/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { create } from "zustand";

export type ProjectAnalysisPhase = "idle" | "analyzing" | "analyzed" | "error";

export interface ProjectAnalysisLanguage {
  name: string;
  count: number;
}

export interface ProjectGitSummary {
  branch: string;
  dirtyCount: number;
}

export interface ProjectAnalysisSnapshot {
  cwd: string;
  phase: ProjectAnalysisPhase;
  projectName: string;
  fileCount: number;
  dirCount: number;
  truncated: boolean;
  languages: ProjectAnalysisLanguage[];
  packageManager: string | null;
  stack: string[];
  entrypoints: string[];
  git: ProjectGitSummary | null;
  durationMs: number;
  analyzedAt?: number;
  error?: string;
}

interface ProjectAnalysisState {
  activeCwd: string | null;
  byCwd: Record<string, ProjectAnalysisSnapshot>;
  setActiveCwd: (cwd: string | null) => void;
  applySnapshot: (snapshot: ProjectAnalysisSnapshot) => void;
  markAnalyzing: (cwd: string, projectName?: string) => void;
  getForCwd: (cwd: string | null) => ProjectAnalysisSnapshot | null;
  clear: (cwd?: string) => void;
}

export function normalizeProjectAnalysisKey(cwd: string): string {
  const cleaned = cwd.trim().replace(/[\\/]+$/, "");
  return /^[A-Za-z]:/.test(cleaned) ? cleaned.toLowerCase() : cleaned;
}

function folderLabel(cwd: string): string {
  const parts = cwd.replace(/\\/g, "/").split("/").filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1]! : cwd;
}

export const useProjectAnalysisStore = create<ProjectAnalysisState>((set, get) => ({
  activeCwd: null,
  byCwd: {},

  setActiveCwd: (cwd) =>
    set(() => ({
      activeCwd: cwd && cwd.trim() ? cwd : null,
    })),

  applySnapshot: (snapshot) =>
    set((state) => {
      const key = normalizeProjectAnalysisKey(snapshot.cwd);
      const prev = state.byCwd[key];
      if (
        prev &&
        prev.phase === snapshot.phase &&
        prev.analyzedAt === snapshot.analyzedAt &&
        prev.fileCount === snapshot.fileCount &&
        prev.error === snapshot.error
      ) {
        return state;
      }
      return {
        byCwd: {
          ...state.byCwd,
          [key]: snapshot,
        },
      };
    }),

  markAnalyzing: (cwd, projectName) =>
    set((state) => {
      const key = normalizeProjectAnalysisKey(cwd);
      const prev = state.byCwd[key];
      if (prev?.phase === "analyzing") return state;
      return {
        byCwd: {
          ...state.byCwd,
          [key]: {
            cwd,
            phase: "analyzing",
            projectName: projectName || prev?.projectName || folderLabel(cwd),
            fileCount: prev?.fileCount ?? 0,
            dirCount: prev?.dirCount ?? 0,
            truncated: prev?.truncated ?? false,
            languages: prev?.languages ?? [],
            packageManager: prev?.packageManager ?? null,
            stack: prev?.stack ?? [],
            entrypoints: prev?.entrypoints ?? [],
            git: prev?.git ?? null,
            durationMs: 0,
          },
        },
      };
    }),

  getForCwd: (cwd) => {
    if (!cwd || !cwd.trim()) return null;
    return get().byCwd[normalizeProjectAnalysisKey(cwd)] ?? null;
  },

  clear: (cwd) =>
    set((state) => {
      if (!cwd) return { byCwd: {} };
      const key = normalizeProjectAnalysisKey(cwd);
      if (!(key in state.byCwd)) return state;
      const next = { ...state.byCwd };
      delete next[key];
      return { byCwd: next };
    }),
}));

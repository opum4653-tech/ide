/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { create } from "zustand";
import { getEditorDiffData, getGitFileDiffContent } from "@ninide/ui-contract/pi-client";
import { invoke } from "@ninide/platform/electron-api";
import { codeLanguage } from "@ninide/platform/files/file-kind";

export type WorkspaceEditorTabKind = "file" | "diff";

export interface WorkspaceEditorTab {
  id: string;
  kind: WorkspaceEditorTabKind;
  path: string;
  title: string;
  language: string;
  content: string;
  savedContent: string;
  originalContent?: string;
  patch?: string;
  staged?: boolean;
  line?: number;
  loading: boolean;
  saving: boolean;
  error?: string;
}

interface WorkspaceTabsState {
  tabs: WorkspaceEditorTab[];
  activeTabId: string | null;
  openFile: (path: string, cwd?: string, line?: number) => Promise<void>;
  openDiff: (path: string, cwd: string, staged?: boolean) => Promise<void>;
  openSessionDiff: (path: string, sessionId?: string, cwd?: string, line?: number) => Promise<void>;
  refreshOpenFiles: (paths?: readonly string[], cwd?: string) => Promise<void>;
  updateContent: (id: string, content: string) => void;
  saveTab: (id: string, cwd?: string) => Promise<boolean>;
  closeTab: (id: string) => void;
  setActiveTab: (id: string | null) => void;
}

function fileBasename(filePath: string): string {
  return filePath.split(/[\\/]/).pop() || filePath;
}

function resolveFullPath(filePath: string, cwd?: string): string {
  if (/^[a-zA-Z]:[\\/]/.test(filePath) || filePath.startsWith("/")) {
    return filePath;
  }
  if (!cwd) return filePath;
  const trimmedCwd = cwd.replace(/[\\/]+$/, "");
  const cleanRel = filePath.replace(/^[\\/]+/, "");
  const sep = trimmedCwd.includes("\\") ? "\\" : "/";
  return `${trimmedCwd}${sep}${cleanRel.replace(/[\\/]/g, sep)}`;
}

function normalizeComparePath(raw: string): string {
  return raw.replace(/\\/g, "/").replace(/\/+/g, "/").toLowerCase();
}

export const useWorkspaceTabsStore = create<WorkspaceTabsState>((set, get) => ({
  tabs: [],
  activeTabId: null,

  setActiveTab: (id) => set({ activeTabId: id }),

  closeTab: (id) =>
    set((state) => {
      const remaining = state.tabs.filter((t) => t.id !== id);
      const nextActive =
        state.activeTabId === id
          ? (remaining[remaining.length - 1]?.id ?? null)
          : state.activeTabId;
      return { tabs: remaining, activeTabId: nextActive };
    }),

  updateContent: (id, content) =>
    set((state) => ({
      tabs: state.tabs.map((t) => (t.id === id ? { ...t, content } : t)),
    })),

  openFile: async (rawPath, cwd, line) => {
    const absPath = resolveFullPath(rawPath, cwd);
    const id = `file:${absPath}`;
    const existing = get().tabs.find((t) => t.id === id);
    if (existing) {
      set((state) => ({
        activeTabId: id,
        tabs: line
          ? state.tabs.map((t) => (t.id === id ? { ...t, line } : t))
          : state.tabs,
      }));
      return;
    }

    const pending: WorkspaceEditorTab = {
      id,
      kind: "file",
      path: absPath,
      title: fileBasename(absPath),
      language: codeLanguage(absPath),
      content: "",
      savedContent: "",
      line,
      loading: true,
      saving: false,
    };

    set((state) => ({
      tabs: [...state.tabs, pending],
      activeTabId: id,
    }));

    try {
      const text = await invoke<string>("shellfs:read-text", {
        path: absPath,
        cwd: cwd ?? null,
        maxBytes: 512 * 1024,
      });
      const content = typeof text === "string" ? text : "";
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === id ? { ...t, content, savedContent: content, loading: false, error: undefined } : t,
        ),
      }));
    } catch (error) {
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === id
            ? { ...t, loading: false, error: String(error).replace(/^Error:\s*/, "") }
            : t,
        ),
      }));
    }
  },

  openDiff: async (relPath, cwd, staged = false) => {
    const id = `diff:${staged ? "staged" : "unstaged"}:${relPath}`;
    const existing = get().tabs.find((t) => t.id === id);
    const title = `${fileBasename(relPath)} (${staged ? "Staged Diff" : "Diff"})`;

    if (!existing) {
      set((state) => ({
        tabs: [
          ...state.tabs,
          {
            id,
            kind: "diff",
            path: relPath,
            title,
            language: "diff",
            content: "",
            savedContent: "",
            staged,
            loading: true,
            saving: false,
          },
        ],
        activeTabId: id,
      }));
    } else {
      set({ activeTabId: id });
    }

    try {
      let result = (await invoke("git:diff", { cwd, path: relPath, staged })) as { patch?: string };
      let effectiveStaged = staged;
      if (!result?.patch?.trim() && !staged) {
        const fallback = (await invoke("git:diff", { cwd, path: relPath, staged: true })) as {
          patch?: string;
        };
        if (fallback?.patch?.trim()) {
          result = fallback;
          effectiveStaged = true;
        }
      }
      const patchText = result?.patch ?? "";
      const diffContent = await getGitFileDiffContent(cwd, relPath, effectiveStaged).catch(() => null);
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === id
            ? {
                ...t,
                patch: patchText,
                originalContent: diffContent?.original,
                content: diffContent?.modified ?? t.content,
                staged: effectiveStaged,
                loading: false,
                error: undefined,
              }
            : t,
        ),
      }));
    } catch (error) {
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === id
            ? { ...t, loading: false, error: String(error).replace(/^Error:\s*/, "") }
            : t,
        ),
      }));
    }
  },

  openSessionDiff: async (rawPath, sessionId, cwd, line) => {
    const absPath = resolveFullPath(rawPath, cwd);
    const id = `session-diff:${sessionId ?? "active"}:${absPath}`;
    const title = `${fileBasename(absPath)} (Review)`;
    const existing = get().tabs.find((t) => t.id === id);

    if (!existing) {
      set((state) => ({
        tabs: [
          ...state.tabs,
          {
            id,
            kind: "diff",
            path: absPath,
            title,
            language: codeLanguage(absPath),
            content: "",
            savedContent: "",
            line,
            loading: true,
            saving: false,
          },
        ],
        activeTabId: id,
      }));
    } else {
      set((state) => ({
        activeTabId: id,
        tabs: state.tabs.map((t) => (t.id === id ? { ...t, loading: true, error: undefined } : t)),
      }));
    }

    try {
      const data = await getEditorDiffData(absPath, sessionId);
      let before = data.before;
      let after = data.after;
      if (!data.hasBaseline && cwd) {
        const gitFallback = await getGitFileDiffContent(cwd, absPath, false).catch(() => null);
        if (gitFallback) {
          before = gitFallback.original;
          after = gitFallback.modified;
        }
      }
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === id
            ? {
                ...t,
                originalContent: before,
                content: after,
                loading: false,
                error: undefined,
              }
            : t,
        ),
      }));
    } catch (error) {
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === id
            ? { ...t, loading: false, error: String(error).replace(/^Error:\s*/, "") }
            : t,
        ),
      }));
    }
  },

  refreshOpenFiles: async (paths, cwd) => {
    const targetKeys = paths
      ? new Set(paths.map((p) => normalizeComparePath(resolveFullPath(p, cwd))))
      : null;
    const matchesTarget = (tabPath: string): boolean => {
      if (!targetKeys) return true;
      const normTab = normalizeComparePath(tabPath);
      if (targetKeys.has(normTab)) return true;
      for (const candidate of targetKeys) {
        if (normTab.endsWith(`/${candidate.replace(/^[./]+/, "")}`)) return true;
      }
      return false;
    };

    const currentTabs = get().tabs.filter((t) => matchesTarget(t.path));
    for (const tab of currentTabs) {
      if (tab.kind === "file") {
        try {
          const text = await invoke<string>("shellfs:read-text", {
            path: tab.path,
            cwd: cwd ?? null,
            maxBytes: 512 * 1024,
          });
          const nextContent = typeof text === "string" ? text : "";
          set((state) => ({
            tabs: state.tabs.map((t) =>
              t.id === tab.id ? { ...t, content: nextContent, savedContent: nextContent, error: undefined } : t,
            ),
          }));
        } catch {
          // If the file was removed because Undo deleted a newly created file, close its tab.
          get().closeTab(tab.id);
        }
      } else if (tab.kind === "diff" && tab.id.startsWith("session-diff:")) {
        get().closeTab(tab.id);
      }
    }
  },

  saveTab: async (id, cwd) => {
    const tab = get().tabs.find((t) => t.id === id);
    if (!tab || tab.kind !== "file") return false;
    set((state) => ({
      tabs: state.tabs.map((t) => (t.id === id ? { ...t, saving: true } : t)),
    }));
    try {
      await invoke("shellfs:write-text", {
        path: tab.path,
        content: tab.content,
        workspaceRoot: cwd ?? null,
        cwd: cwd ?? null,
      });
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === id ? { ...t, savedContent: t.content, saving: false, error: undefined } : t,
        ),
      }));
      return true;
    } catch (error) {
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === id ? { ...t, saving: false, error: String(error).replace(/^Error:\s*/, "") } : t,
        ),
      }));
      return false;
    }
  },
}));

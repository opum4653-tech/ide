/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { create } from "zustand";
import {
  brainArtifactDisplayTitle,
  getEditorDiffData,
  getGitFileDiffContent,
  isBrainArtifactPath,
  readBrainArtifact,
  saveBrainArtifact,
} from "@app/contract/ninsorAgentClient";
import { invoke } from "@app/platform/electronApi";
import {
  codeLanguage,
  isSvgFile,
  isTextEditableKind,
  toPreviewDataUrl,
  detectPreviewKind,
} from "@app/platform/files/fileKind";
import { resolveEditorContribution, type EditorViewId } from "./editorResolver";

export type WorkspaceEditorTabKind = "file" | "diff";

export const PREVIEW_EDITORS_STORAGE_KEY = "app.workspaceEditor.previewEditorsEnabled";
export const GROUP_LOCKED_STORAGE_KEY = "app.workspaceEditor.groupLocked";

function readStoredBoolean(key: string, fallback: boolean): boolean {
  try {
    if (typeof window === "undefined" || !window.localStorage) return fallback;
    const raw = window.localStorage.getItem(key);
    if (raw === "true") return true;
    if (raw === "false") return false;
    return fallback;
  } catch {
    return fallback;
  }
}

function writeStoredBoolean(key: string, value: boolean): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(key, value ? "true" : "false");
  } catch {
    // Ignore storage write failures (private mode / quota).
  }
}

function isTabDirty(tab: WorkspaceEditorTab): boolean {
  return tab.kind === "file" && tab.content !== tab.savedContent;
}

function notifyGroupLocked(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("app:editor-group-locked"));
}

export interface WorkspaceEditorTab {
  id: string;
  kind: WorkspaceEditorTabKind;
  path: string;
  title: string;
  language: string;
  isBrainArtifact?: boolean;
  isPreview?: boolean;
  svgViewMode?: "preview" | "source";
  content: string;
  savedContent: string;
  originalContent?: string;
  patch?: string;
  staged?: boolean;
  line?: number;
  endLine?: number;
  selectionNonce?: number;
  isTruncated?: boolean;
  loading: boolean;
  saving: boolean;
  error?: string;
}

export interface OpenFileOptions {
  preview?: boolean;
  overrideViewId?: EditorViewId;
}

interface WorkspaceTabsState {
  tabs: WorkspaceEditorTab[];
  activeTabId: string | null;
  previewEditorsEnabled: boolean;
  groupLocked: boolean;
  openFile: (
    path: string,
    cwd?: string,
    line?: number,
    endLine?: number,
    options?: OpenFileOptions,
  ) => Promise<void>;
  openDiff: (path: string, cwd: string, staged?: boolean) => Promise<void>;
  openSessionDiff: (path: string, sessionId?: string, cwd?: string, line?: number) => Promise<void>;
  refreshOpenFiles: (paths?: readonly string[], cwd?: string) => Promise<void>;
  updateContent: (id: string, content: string) => void;
  promoteTab: (id: string) => void;
  toggleSvgViewMode: (id: string) => void;
  saveTab: (id: string, cwd?: string) => Promise<boolean>;
  closeTab: (id: string) => void;
  closeAllTabs: () => number;
  closeSavedTabs: () => { closed: number; keptDirty: number };
  hasDirtyTabs: () => boolean;
  setActiveTab: (id: string | null) => void;
  setPreviewEditorsEnabled: (enabled: boolean) => void;
  togglePreviewEditors: () => void;
  setGroupLocked: (locked: boolean) => void;
  toggleGroupLocked: () => void;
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

const TRUNCATED_PREVIEW_SENTINEL = "\n\n...(truncated for preview)";

function normalizeComparePath(raw: string): string {
  const normalized = raw.replace(/\\/g, "/").replace(/\/+/g, "/");
  const isWinPath = /^[a-zA-Z]:\//.test(normalized) || normalized.startsWith("//");
  return isWinPath ? normalized.toLowerCase() : normalized;
}

let nextSelectionNonce = 1;

function normalizeLineRange(line?: number, endLine?: number): { line?: number; endLine?: number; selectionNonce?: number } {
  if (typeof line !== "number" || !Number.isFinite(line) || line < 1) return {};
  const start = Math.floor(line);
  const end =
    typeof endLine === "number" && Number.isFinite(endLine) && endLine >= start
      ? Math.floor(endLine)
      : undefined;
  return {
    line: start,
    ...(end !== undefined ? { endLine: end } : {}),
    selectionNonce: nextSelectionNonce++,
  };
}

export const useWorkspaceTabsStore = create<WorkspaceTabsState>((set, get) => ({
  tabs: [],
  activeTabId: null,
  previewEditorsEnabled: readStoredBoolean(PREVIEW_EDITORS_STORAGE_KEY, true),
  groupLocked: readStoredBoolean(GROUP_LOCKED_STORAGE_KEY, false),

  setActiveTab: (id) => set({ activeTabId: id }),

  setPreviewEditorsEnabled: (enabled) => {
    writeStoredBoolean(PREVIEW_EDITORS_STORAGE_KEY, enabled);
    set((state) => ({
      previewEditorsEnabled: enabled,
      tabs: enabled ? state.tabs : state.tabs.map((t) => (t.isPreview ? { ...t, isPreview: false } : t)),
    }));
  },

  togglePreviewEditors: () => {
    get().setPreviewEditorsEnabled(!get().previewEditorsEnabled);
  },

  setGroupLocked: (locked) => {
    writeStoredBoolean(GROUP_LOCKED_STORAGE_KEY, locked);
    set({ groupLocked: locked });
  },

  toggleGroupLocked: () => {
    get().setGroupLocked(!get().groupLocked);
  },

  promoteTab: (id) =>
    set((state) => ({
      tabs: state.tabs.map((t) => (t.id === id && t.isPreview ? { ...t, isPreview: false } : t)),
    })),

  toggleSvgViewMode: (id) =>
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.id === id && isSvgFile(t.path)
          ? { ...t, svgViewMode: t.svgViewMode === "source" ? "preview" : "source" }
          : t,
      ),
    })),

  hasDirtyTabs: () => get().tabs.some(isTabDirty),

  closeTab: (id) =>
    set((state) => {
      const remaining = state.tabs.filter((t) => t.id !== id);
      const nextActive =
        state.activeTabId === id
          ? (remaining[remaining.length - 1]?.id ?? null)
          : state.activeTabId;
      if (remaining.length === 0 && state.groupLocked) {
        writeStoredBoolean(GROUP_LOCKED_STORAGE_KEY, false);
        return { tabs: remaining, activeTabId: nextActive, groupLocked: false };
      }
      return { tabs: remaining, activeTabId: nextActive };
    }),

  closeAllTabs: () => {
    const count = get().tabs.length;
    if (get().groupLocked) {
      writeStoredBoolean(GROUP_LOCKED_STORAGE_KEY, false);
    }
    set({ tabs: [], activeTabId: null, groupLocked: false });
    return count;
  },

  closeSavedTabs: () => {
    const state = get();
    const kept = state.tabs.filter(isTabDirty);
    const closed = state.tabs.length - kept.length;
    if (closed === 0) {
      return { closed: 0, keptDirty: kept.length };
    }
    const activeStillOpen = state.activeTabId && kept.some((t) => t.id === state.activeTabId);
    const nextActive = activeStillOpen
      ? state.activeTabId
      : (kept[kept.length - 1]?.id ?? null);
    if (kept.length === 0 && state.groupLocked) {
      writeStoredBoolean(GROUP_LOCKED_STORAGE_KEY, false);
      set({ tabs: kept, activeTabId: nextActive, groupLocked: false });
      return { closed, keptDirty: kept.length };
    }
    set({ tabs: kept, activeTabId: nextActive });
    return { closed, keptDirty: kept.length };
  },

  updateContent: (id, content) =>
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.id === id ? { ...t, content, ...(t.isPreview ? { isPreview: false } : {}) } : t,
      ),
    })),

  openFile: async (rawPath, cwd, line, endLine, options) => {
    const absPath = resolveFullPath(rawPath, cwd);
    const id = `file:${absPath}`;
    const rangePatch = normalizeLineRange(line, endLine);
    const brainArtifact = isBrainArtifactPath(absPath);
    const existing = get().tabs.find((t) => t.id === id);
    if (existing) {
      set((state) => ({
        activeTabId: id,
        tabs:
          rangePatch.line !== undefined || (options?.preview === false && existing.isPreview)
            ? state.tabs.map((t) =>
                t.id === id
                  ? {
                      ...t,
                      ...(options?.preview === false ? { isPreview: false } : {}),
                      ...(rangePatch.line !== undefined
                        ? {
                            line: rangePatch.line,
                            endLine: rangePatch.endLine,
                            selectionNonce: rangePatch.selectionNonce,
                          }
                        : {}),
                    }
                  : t,
              )
            : state.tabs,
      }));
      return;
    }

    if (get().groupLocked && get().tabs.length > 0) {
      notifyGroupLocked();
      return;
    }

    const openAsPreview = options?.preview ?? get().previewEditorsEnabled;

    const pending: WorkspaceEditorTab = {
      id,
      kind: "file",
      path: absPath,
      title: brainArtifact ? brainArtifactDisplayTitle(absPath) : fileBasename(absPath),
      language: codeLanguage(absPath),
      ...(brainArtifact ? { isBrainArtifact: true } : {}),
      ...(openAsPreview ? { isPreview: true } : {}),
      ...(isSvgFile(absPath)
        ? { svgViewMode: options?.overrideViewId === "svgSource" ? ("source" as const) : ("preview" as const) }
        : {}),
      content: "",
      savedContent: "",
      ...rangePatch,
      loading: true,
      saving: false,
    };

    set((state) => {
      if (openAsPreview && state.previewEditorsEnabled) {
        const previewIdx = state.tabs.findIndex(
          (t) => t.isPreview && !isTabDirty(t) && !t.saving,
        );
        if (previewIdx >= 0) {
          const nextTabs = state.tabs.slice();
          nextTabs[previewIdx] = pending;
          return { tabs: nextTabs, activeTabId: id };
        }
      }
      return {
        tabs: [...state.tabs, pending],
        activeTabId: id,
      };
    });

    try {
      let content = "";
      let resolvedTitle: string | undefined;
      if (brainArtifact) {
        const doc = await readBrainArtifact(absPath);
        content = doc.content;
        resolvedTitle = brainArtifactDisplayTitle(absPath, doc.title);
      } else {
        const resolution = resolveEditorContribution(absPath, {
          tabKind: "file",
          overrideViewId: options?.overrideViewId,
        });
        if (resolution.viewId === "binaryFallback") {
          content = "";
        } else if (resolution.readAsBase64) {
          const base64 = await invoke<string>("shellfs:read-file-base64", {
            path: absPath,
            cwd: cwd ?? null,
          });
          content = typeof base64 === "string" ? toPreviewDataUrl(absPath, base64) : "";
        } else {
          const text = await invoke<string>("shellfs:read-text", {
            path: absPath,
            cwd: cwd ?? null,
            maxBytes: 512 * 1024,
          });
          content = typeof text === "string" ? text : "";
        }
      }
      const isTruncated = content.endsWith(TRUNCATED_PREVIEW_SENTINEL);
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === id
            ? {
                ...t,
                ...(resolvedTitle ? { title: resolvedTitle } : {}),
                content,
                savedContent: content,
                isTruncated,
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

  openDiff: async (relPath, cwd, staged = false) => {
    const id = `diff:${staged ? "staged" : "unstaged"}:${relPath}`;
    const existing = get().tabs.find((t) => t.id === id);
    const title = `${fileBasename(relPath)} (${staged ? "Staged Diff" : "Diff"})`;

    if (!existing) {
      if (get().groupLocked && get().tabs.length > 0) {
        notifyGroupLocked();
        return;
      }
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
      if (get().groupLocked && get().tabs.length > 0) {
        notifyGroupLocked();
        return;
      }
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
          let nextContent = "";
          if (isBrainArtifactPath(tab.path)) {
            const doc = await readBrainArtifact(tab.path);
            nextContent = doc.content;
          } else {
            const previewKind = detectPreviewKind(tab.path);
            if (previewKind === "binary") {
              nextContent = "";
            } else if (!isSvgFile(tab.path) && !isTextEditableKind(previewKind)) {
              const base64 = await invoke<string>("shellfs:read-file-base64", {
                path: tab.path,
                cwd: cwd ?? null,
              });
              nextContent = typeof base64 === "string" ? toPreviewDataUrl(tab.path, base64) : "";
            } else {
              const text = await invoke<string>("shellfs:read-text", {
                path: tab.path,
                cwd: cwd ?? null,
                maxBytes: 512 * 1024,
              });
              nextContent = typeof text === "string" ? text : "";
            }
          }
          const isTruncated = nextContent.endsWith(TRUNCATED_PREVIEW_SENTINEL);
          set((state) => ({
            tabs: state.tabs.map((t) =>
              t.id === tab.id ? { ...t, content: nextContent, savedContent: nextContent, isTruncated, error: undefined } : t,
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
    if (tab.isTruncated || tab.savedContent.endsWith(TRUNCATED_PREVIEW_SENTINEL)) {
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === id
            ? { ...t, error: "File exceeds the 512 KB preview limit and cannot be overwritten from this tab." }
            : t,
        ),
      }));
      return false;
    }
    if (!isBrainArtifactPath(tab.path) && !isSvgFile(tab.path) && !isTextEditableKind(detectPreviewKind(tab.path))) {
      return false;
    }
    set((state) => ({
      tabs: state.tabs.map((t) => (t.id === id ? { ...t, saving: true } : t)),
    }));
    try {
      if (isBrainArtifactPath(tab.path)) {
        await saveBrainArtifact(tab.path, tab.content);
      } else {
        await invoke("shellfs:write-text", {
          path: tab.path,
          content: tab.content,
          workspaceRoot: cwd ?? null,
          cwd: cwd ?? null,
        });
      }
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

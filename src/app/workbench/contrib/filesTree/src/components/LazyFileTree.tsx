/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { localize } from "@app/nls";
import type { FileTreeContextMenuItem } from "./FileTree";
import { FileTree } from "./FileTree";
import type { TreeNode } from "../lib/treeUtils";
import { useLiveStatusStore } from "@app/ui-state/live-status-store";

export interface LazyFileTreeEntry {
   
  name: string;
   
  path: string;
   
  kind: string;
   
  size?: number;
}

type DirState =
  | { status: "loading" }
  | { status: "ready"; entries: LazyFileTreeEntry[] }
  | { status: "error"; message: string };

export interface LazyFileTreeProps {
   
  rootPath?: string;

  loadDir?(dirPath: string): Promise<LazyFileTreeEntry[]>;
   
  selectedPath?: string;
   
  onFileSelect?(path: string): void;

  multiSelect?: boolean;
  onSelectionChange?(paths: ReadonlySet<string>): void;

  onMove?(source: LazyFileTreeEntry, targetDir: string): void;
   
  contextMenuItems?(node: TreeNode): FileTreeContextMenuItem[];
   
  onReveal?(path: string): void;
  onToast?(message: string): void;
   
  showFileSize?: boolean;
  height?: number | string;
  className?: string;
  emptyLabel?: string;
  loadingLabel?: string;
  missingRootLabel?: string;
   
  noLoaderLabel?: string;
}

function toTreeNode(
  entry: LazyFileTreeEntry,
  loaded: ReadonlyMap<string, DirState>,
): TreeNode {
  const isDir = entry.kind !== "file";
  const state = isDir ? loaded.get(entry.path) : undefined;
  return {
    id: entry.path,
    name: entry.name,
    path: entry.path,
    kind: isDir ? "dir" : "file",

    children:
      state?.status === "ready"
        ? state.entries.map((child) => toTreeNode(child, loaded))
        : undefined,
  };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
     
  }
  return false;
}

export function LazyFileTree({
  rootPath,
  loadDir,
  selectedPath,
  onFileSelect,
  multiSelect = false,
  onSelectionChange,
  onMove,
  contextMenuItems,
  onReveal,
  onToast,
  showFileSize = true,
  height = "100%",
  className,
  emptyLabel = localize("filesTree.lazy.empty", "Select a file to view its content"),
  loadingLabel = localize("filesTree.lazy.loading", "Loading file tree…"),
  missingRootLabel = localize("filesTree.lazy.missingRoot", "Workspace directory (cwd) is not set."),
  noLoaderLabel = localize("filesTree.lazy.noLoader", "Directory loader (loadDir) was not provided."),
}: LazyFileTreeProps) {
  const root = rootPath ?? "";
  const [dirs, setDirs] = useState<Map<string, DirState>>(() => new Map());
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  const inFlightRef = useRef<Set<string>>(new Set());

  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(
    async (dirPath: string): Promise<void> => {
      if (!dirPath || !loadDir) return;
      if (inFlightRef.current.has(dirPath)) return;
      inFlightRef.current.add(dirPath);
      if (mountedRef.current) {
        setDirs((prev) => {
          const next = new Map(prev);
          next.set(dirPath, { status: "loading" });
          return next;
        });
      }
      try {
        const entries = await loadDir(dirPath);
        if (!mountedRef.current) return;
        setDirs((prev) => {
          const next = new Map(prev);
          next.set(dirPath, { status: "ready", entries });
          return next;
        });
      } catch (error) {
        if (!mountedRef.current) return;
        const message = String(error).replace(/^Error:\s*/, "");
        setDirs((prev) => {
          const next = new Map(prev);
          next.set(dirPath, { status: "error", message });
          return next;
        });

        setExpanded((prev) => {
          if (!prev.has(dirPath)) return prev;
          const next = new Set(prev);
          next.delete(dirPath);
          return next;
        });
        onToast?.(localize("filesTree.lazy.readDirFailed", "Failed to read directory: {0}", message));
      } finally {
        inFlightRef.current.delete(dirPath);
      }
    },
    [loadDir, onToast],
  );

  useEffect(() => {
    inFlightRef.current.clear();
    setDirs(new Map());
    if (!root) {
      setExpanded(new Set());
      return;
    }
    setExpanded(new Set([root]));
    void load(root);

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root]);

  const fsVersion = useLiveStatusStore((s) => s.fsVersion);
  useEffect(() => {
    if (!root || fsVersion === 0) return;
    const dirsToRefresh = new Set<string>([root]);
    for (const id of expanded) {
      dirsToRefresh.add(id);
    }
    for (const dirPath of dirsToRefresh) {
      void load(dirPath);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fsVersion]);

  const handleExpandedChange = useCallback(
    (next: Set<string>) => {
      for (const id of next) {
        if (expanded.has(id)) continue;
        const state = dirs.get(id);
        if (state?.status === "ready" || state?.status === "loading") continue;
        void load(id);  
      }
      setExpanded(next);
    },
    [dirs, expanded, load],
  );

  const nodes = useMemo(() => {
    const state = dirs.get(root);
    if (state?.status !== "ready") return [];
    return state.entries.map((entry) => toTreeNode(entry, dirs));
  }, [dirs, root]);

  const rootState = dirs.get(root);

  const selectedIds = useMemo<ReadonlySet<string> | undefined>(() => {
    if (multiSelect) return undefined;  
    return new Set(selectedPath ? [selectedPath] : []);
  }, [multiSelect, selectedPath]);

  const handleSelect = useCallback(
    (node: TreeNode) => {
      if (node.kind === "file") {
        onFileSelect?.(node.path);
        return;
      }
       
      const next = new Set(expanded);
      if (next.has(node.id)) next.delete(node.id);
      else next.add(node.id);
      handleExpandedChange(next);
    },
    [expanded, handleExpandedChange, onFileSelect],
  );

  const renderContextMenu = useCallback(
    (node: TreeNode): FileTreeContextMenuItem[] => {
      const isFile = node.kind === "file";
      const items: FileTreeContextMenuItem[] = [];
      if (isFile) {
        items.push({ label: localize("filesTree.menu.open", "Open"), onSelect: () => onFileSelect?.(node.path) });
      }
      items.push({
        label: localize("filesTree.menu.copyPath", "Copy Path"),
        onSelect: () => {
          void copyText(node.path).then((ok) => {
            if (!ok) onToast?.(localize("filesTree.menu.copyPathFailed", "Failed to copy path: clipboard unavailable"));
          });
        },
      });
      if (onReveal) {
        items.push({
          label: localize("filesTree.menu.revealInFolder", "Reveal in Folder"),
          onSelect: () => onReveal(node.path),
        });
      }
       
      const refreshTarget = isFile ? parentDirOf(node.path, root) : node.path;
      items.push({
        label: localize("common.refresh", "Refresh"),
        separatorBefore: true,
        onSelect: () => void load(refreshTarget),
      });
      const extra = contextMenuItems?.(node);
      return extra?.length ? [...items, ...extra] : items;
    },
    [contextMenuItems, load, onFileSelect, onReveal, onToast, root],
  );

  if (!root) {
    return <div className="file-tree__empty">{missingRootLabel}</div>;
  }
  if (!loadDir) {
    return (
      <div className="file-tree__empty">{noLoaderLabel}</div>
    );
  }

  return (
    <FileTree
      nodes={nodes}
      expandedIds={expanded}
      onExpandedChange={handleExpandedChange}
      selectedIds={selectedIds}
      onSelectionChange={
        multiSelect
          ? (next) => onSelectionChange?.(next)
          : undefined
      }
      onSelect={handleSelect}
      onOpen={(node) => {
        if (node.kind === "file") onFileSelect?.(node.path);
      }}
      dragEnabled={Boolean(onMove)}
      onMove={
        onMove
          ? (source, target) => {
              const entry = findEntry(dirs, source.path, root);
              if (entry) onMove(entry, target.path);
            }
          : undefined
      }
      renderContextMenu={renderContextMenu}
      renderBadge={
        showFileSize
          ? (node) => {
              if (node.kind !== "file") return null;
              const entry = findEntry(dirs, node.path, root);
              if (!entry?.size) return null;
              return formatBytes(entry.size);
            }
          : undefined
      }
      className={className}
      height={height}
      loading={rootState?.status === "loading" || rootState === undefined}
      emptyLabel={
        rootState?.status === "loading" || rootState === undefined
          ? loadingLabel
          : emptyLabel
      }
    />
  );
}

function findEntry(
  dirs: ReadonlyMap<string, DirState>,
  targetPath: string,
  fallbackDir: string,
): LazyFileTreeEntry | undefined {
  const parent = dirs.get(parentDirOf(targetPath, fallbackDir));
  if (parent?.status !== "ready") return undefined;
  return parent.entries.find((e) => e.path === targetPath);
}

function parentDirOf(target: string, fallback: string): string {
  const cut = Math.max(target.lastIndexOf("/"), target.lastIndexOf("\\"));
  if (cut <= 0) return fallback;
  return target.slice(0, cut) || fallback;
}

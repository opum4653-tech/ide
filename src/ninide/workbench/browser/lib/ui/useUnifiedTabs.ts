/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SessionArtifact } from "@/lib/agent/sessionArtifacts";
import type { FileChange } from "@/lib/files/fileChanges";

export type WorkspaceView =
  | "artifacts"
  | "fileTree"
  | "preview"
  | "changes";

export type TabKind = "artifact" | "file" | "preview" | "changes";

export interface UnifiedTab {
   
  id: string;
  kind: TabKind;
   
  label: string;
   
  subtitle?: string;
   
  artifactId?: string;
   
  filePath?: string;
   
  browserUrl?: string;
   
  viewWhenActive: WorkspaceView;
   
  ownerKey?: string;
}

export interface UseUnifiedTabsOptions {
   
  resetKey?: string;
   
  enabled: boolean;
   
  currentView: WorkspaceView;
   
  selectedArtifactId?: string;
  selectedFilePath?: string;
  browserUrl?: string;
   
  artifacts: SessionArtifact[];
  changes: FileChange[];
   
  onViewChange: (view: WorkspaceView) => void;
  onArtifactSelect: (id?: string) => void;
  onFileSelect?: (path?: string) => void;
  onBrowserUrlChange?: (url?: string) => void;
   
  onAllTabsClosed?: () => void;
}

export function lastSegment(filePath?: string): string {
  if (!filePath) return filePath ?? "";
  const normalized = filePath.replace(/\\/g, "/");
  const idx = normalized.lastIndexOf("/");
  return idx === -1 ? normalized : normalized.slice(idx + 1);
}

export function deriveBrowserLabel(url: string): string {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname.replace(/\/$/, "");
    const last = path.length > 1 ? lastSegment(path) : "";
    if (last) {
      try {
        return decodeURIComponent(last);
      } catch {
        return last;
      }
    }
    return parsed.host || url;
  } catch {
    const seg = lastSegment(url) || url;
    try {
      return decodeURIComponent(seg);
    } catch {
      return seg;
    }
  }
}

function getTabSignature(tab: UnifiedTab): string {
  switch (tab.kind) {
    case "artifact":
    case "changes":
      return `${tab.kind}:${tab.artifactId ?? ""}`;
    case "file":
      return `file:${tab.filePath ?? ""}`;
    case "preview":
      return `preview:${tab.browserUrl ?? ""}`;
    default:
      return tab.id;
  }
}

const RECENTLY_CLOSED_SUPPRESSION_MS = 1000;

function pruneRecentlyClosedSignatures(
  signatures: Map<string, number>,
  now = Date.now(),
): void {
  signatures.forEach((closedAt, signature) => {
    if (now - closedAt > RECENTLY_CLOSED_SUPPRESSION_MS)
      signatures.delete(signature);
  });
}

function rememberRecentlyClosedTabs(
  signatures: Map<string, number>,
  tabs: UnifiedTab[],
): void {
  const now = Date.now();
  pruneRecentlyClosedSignatures(signatures, now);
  tabs.forEach((tab) => signatures.set(getTabSignature(tab), now));
}

function shouldSuppressRecentlyClosedAutoOpen(
  signatures: Map<string, number>,
  candidate: UnifiedTab,
): boolean {
  pruneRecentlyClosedSignatures(signatures);
  if (signatures.size === 0) return false;
  if (signatures.has(getTabSignature(candidate))) return true;
  signatures.clear();
  return false;
}

export function deriveActiveTab(options: UseUnifiedTabsOptions): UnifiedTab | null {
  const { currentView } = options;
  if (currentView === "artifacts") {
    const id = options.selectedArtifactId;
    if (!id) return null;
    const artifact = options.artifacts.find((a) => a.id === id);
    if (!artifact) return null;
    return {
      id: `artifact:${artifact.id}`,
      kind: "artifact",
      label: artifact.title || artifact.path || artifact.id,
      subtitle: artifact.path,
      artifactId: artifact.id,
      viewWhenActive: "artifacts",
    };
  }
  if (currentView === "changes") {
    const id = options.selectedArtifactId;
    if (!id) return null;
    const change = options.changes.find((c) => c.path === id);
    if (!change) return null;
    return {
      id: `changes:${change.path}`,
      kind: "changes",
      label: change.name,
      subtitle: change.path,
      artifactId: change.path,
      viewWhenActive: "changes",
    };
  }
  if (currentView === "fileTree") {
    const path = options.selectedFilePath;
    if (!path) return null;
    return {
      id: `file:${path}`,
      kind: "file",
      label: lastSegment(path),
      subtitle: path,
      filePath: path,
      viewWhenActive: "fileTree",
    };
  }
  if (currentView === "preview") {
    const url = options.browserUrl;
    if (!url) return null;
    return {
      id: "preview:current",
      kind: "preview",
      label: deriveBrowserLabel(url),
      subtitle: url,
      browserUrl: url,
      viewWhenActive: "preview",
    };
  }
  return null;
}

function isTabStillValid(
  tab: UnifiedTab,
  options: UseUnifiedTabsOptions,
): boolean {
  switch (tab.kind) {
    case "artifact":
      return (
        !!tab.artifactId &&
        options.artifacts.some((a) => a.id === tab.artifactId)
      );
    case "changes":
      return (
        !!tab.artifactId &&
        options.changes.some((c) => c.path === tab.artifactId)
      );
    case "file":
    case "preview":
      return true;
    default:
      return true;
  }
}

function activateTab(tab: UnifiedTab, options: UseUnifiedTabsOptions): void {
  if (options.currentView !== tab.viewWhenActive)
    options.onViewChange(tab.viewWhenActive);
  switch (tab.kind) {
    case "artifact":
    case "changes":
      options.onArtifactSelect(tab.artifactId);
      return;
    case "file":
      options.onFileSelect?.(tab.filePath);
      return;
    case "preview":
      options.onBrowserUrlChange?.(tab.browserUrl);
      return;
  }
}

function clearAllSelections(options: UseUnifiedTabsOptions): void {
  options.onArtifactSelect(undefined);
  options.onFileSelect?.(undefined);
  options.onBrowserUrlChange?.(undefined);
}

function applyTabOrder(
  tabs: UnifiedTab[],
  orderedIds: string[],
): UnifiedTab[] {
  if (orderedIds.length === 0) return tabs;
  const byId = new Map(tabs.map((tab) => [tab.id, tab]));
  const next: UnifiedTab[] = [];
  orderedIds.forEach((id) => {
    const tab = byId.get(id);
    if (tab && !next.includes(tab)) next.push(tab);
  });
  tabs.forEach((tab) => {
    if (!next.includes(tab)) next.push(tab);
  });
  if (
    next.length === tabs.length &&
    next.every((tab, index) => tab.id === tabs[index]?.id)
  )
    return tabs;
  return next;
}

const SESSION_TABS_CACHE_LIMIT = 50;
const sessionTabsCache = new Map<string, UnifiedTab[]>();

function cloneTabs(tabs: UnifiedTab[]): UnifiedTab[] {
  return tabs.map((tab) => ({ ...tab }));
}

function restoreSessionTabs(resetKey?: string): UnifiedTab[] {
  if (resetKey === undefined) return [];
  const cached = sessionTabsCache.get(resetKey);
  if (!cached) return [];
   
  sessionTabsCache.delete(resetKey);
  sessionTabsCache.set(resetKey, cached);
  return filterTabsByOwner(cloneTabs(cached), resetKey);
}

function saveSessionTabs(resetKey: string | undefined, tabs: UnifiedTab[]): void {
  if (resetKey === undefined) return;
  sessionTabsCache.delete(resetKey);
  sessionTabsCache.set(resetKey, cloneTabs(tabs));
  while (sessionTabsCache.size > SESSION_TABS_CACHE_LIMIT) {
    const oldest = sessionTabsCache.keys().next().value;
    if (!oldest) return;
    sessionTabsCache.delete(oldest);
  }
}

function collectArtifactTabIds(tabs: UnifiedTab[]): Set<string> {
  const ids = new Set<string>();
  tabs.forEach((tab) => {
    if (
      (tab.kind === "artifact" || tab.kind === "changes") &&
      tab.artifactId
    )
      ids.add(tab.artifactId);
  });
  return ids;
}

function findMissingArtifactIds(
  expectedIds: Set<string>,
  options: UseUnifiedTabsOptions,
): string[] {
  if (expectedIds.size === 0) return [];
  const availableIds = new Set<string>([
    ...options.artifacts.map((a) => a.id),
    ...options.changes.map((c) => c.path),
  ]);
  return Array.from(expectedIds).filter((id) => !availableIds.has(id));
}

function filterTabsByOwner(
  tabs: UnifiedTab[],
  resetKey: string | undefined,
): UnifiedTab[] {
  if (resetKey === undefined) return tabs;
  return tabs.filter(
    (tab) => tab.ownerKey === undefined || tab.ownerKey === resetKey,
  );
}

export interface UseUnifiedTabsResult {
   
  tabs: UnifiedTab[];
   
  activeTabId?: string;
   
  setActiveTab: (id: string) => void;
   
  closeTab: (id: string) => void;
   
  reorderTabs: (orderedIds: string[]) => void;
}

export function useUnifiedTabs(
  options: UseUnifiedTabsOptions,
): UseUnifiedTabsResult {
  const initialOpenTabsRef = useRef<UnifiedTab[] | undefined>(undefined);
  if (initialOpenTabsRef.current === undefined)
    initialOpenTabsRef.current = restoreSessionTabs(options.resetKey);
  const [openTabs, setOpenTabs] = useState<UnifiedTab[]>(
    () => initialOpenTabsRef.current ?? [],
  );

  const optionsRef = useRef(options);
  optionsRef.current = options;
  const openTabsRef = useRef(openTabs);
  openTabsRef.current = openTabs;
  const prevResetKeyRef = useRef(options.resetKey);
  const skipNextAutoOpenRef = useRef(false);
  const recentlyClosedTabSignaturesRef = useRef(new Map<string, number>());
  const pendingRestoreArtifactIdsRef = useRef(
    collectArtifactTabIds(initialOpenTabsRef.current ?? []),
  );

  useEffect(
    () => () => {
      saveSessionTabs(optionsRef.current.resetKey, openTabsRef.current);
    },
    [],
  );

  useEffect(() => {
    if (prevResetKeyRef.current !== options.resetKey) return;
    saveSessionTabs(options.resetKey, openTabs);
  }, [options.resetKey, openTabs]);

  useEffect(() => {
    const prevKey = prevResetKeyRef.current;
    const nextKey = options.resetKey;
    if (prevKey === nextKey) return;
    saveSessionTabs(prevKey, openTabsRef.current);
    prevResetKeyRef.current = nextKey;
    const restored = restoreSessionTabs(nextKey);
    setOpenTabs(restored);
    skipNextAutoOpenRef.current = true;
    recentlyClosedTabSignaturesRef.current.clear();
    pendingRestoreArtifactIdsRef.current = collectArtifactTabIds(restored);
  }, [options.resetKey]);

  const activeTabCandidate = useMemo(
    () => deriveActiveTab(options),
    [
      options.currentView,
      options.selectedArtifactId,
      options.selectedFilePath,
      options.browserUrl,
      options.artifacts,
      options.changes,
    ],
  );
  const activeTabId = activeTabCandidate?.id;

  useEffect(() => {
    if (!options.enabled) return;
    if (!activeTabCandidate) {
      skipNextAutoOpenRef.current = false;
      recentlyClosedTabSignaturesRef.current.clear();
      return;
    }
    if (skipNextAutoOpenRef.current) {
      skipNextAutoOpenRef.current = false;
      return;
    }
    if (
      shouldSuppressRecentlyClosedAutoOpen(
        recentlyClosedTabSignaturesRef.current,
        activeTabCandidate,
      )
    )
      return;
    const candidateWithOwner: UnifiedTab = {
      ...activeTabCandidate,
      ownerKey: options.resetKey,
    };
    setOpenTabs((prev) => {
      const existingIdx = prev.findIndex(
        (t) => t.id === candidateWithOwner.id,
      );
      if (existingIdx === -1) return [...prev, candidateWithOwner];
      const existing = prev[existingIdx];
      if (
        existing.label === candidateWithOwner.label &&
        existing.subtitle === candidateWithOwner.subtitle &&
        existing.browserUrl === candidateWithOwner.browserUrl &&
        existing.filePath === candidateWithOwner.filePath &&
        existing.artifactId === candidateWithOwner.artifactId &&
        existing.ownerKey === candidateWithOwner.ownerKey
      )
        return prev;
      const next = [...prev];
      next[existingIdx] = candidateWithOwner;
      return next;
    });
  }, [options.enabled, activeTabCandidate, options.resetKey]);

  useEffect(() => {
    if (
      findMissingArtifactIds(
        pendingRestoreArtifactIdsRef.current,
        optionsRef.current,
      ).length > 0
    )
      return;
    if (pendingRestoreArtifactIdsRef.current.size > 0)
      pendingRestoreArtifactIdsRef.current = new Set();
    setOpenTabs((prev) => {
      const filtered = prev.filter((tab) =>
        isTabStillValid(tab, optionsRef.current),
      );
      return filtered.length === prev.length ? prev : filtered;
    });
  }, [options.artifacts, options.changes]);

  const setActiveTab = useCallback(
    (id: string) => {
      const tab = openTabs.find((t) => t.id === id);
      if (!tab) return;
      activateTab(tab, optionsRef.current);
    },
    [openTabs],
  );

  const closeTab = useCallback(
    (id: string) => {
      setOpenTabs((prev) => {
        const index = prev.findIndex((t) => t.id === id);
        if (index === -1) return prev;
        const closingTab = prev[index];
        const isActive = activeTabId === id;
        const opts = optionsRef.current;

        const linkedArtifactTabIds: string[] = [];
        if (closingTab.kind === "preview" && opts.selectedArtifactId) {
          for (const t of prev) {
            if (
              t.id !== id &&
              (t.kind === "artifact" || t.kind === "changes") &&
              t.artifactId === opts.selectedArtifactId
            )
              linkedArtifactTabIds.push(t.id);
          }
        }
        const idsToRemove = new Set([id, ...linkedArtifactTabIds]);
        rememberRecentlyClosedTabs(
          recentlyClosedTabSignaturesRef.current,
          prev.filter((t) => idsToRemove.has(t.id)),
        );
        const next = prev.filter((t) => !idsToRemove.has(t.id));
        if (next.length === 0) {
          clearAllSelections(opts);
          opts.onAllTabsClosed?.();
          if (
            closingTab.kind === "preview" &&
            opts.currentView === "preview"
          )
            opts.onViewChange("artifacts");
          return next;
        }
        if (closingTab.kind === "preview") {
          opts.onBrowserUrlChange?.(undefined);
          opts.onArtifactSelect(undefined);
          if (opts.currentView === "preview")
            opts.onViewChange("artifacts");
        }
        if (!isActive) return next;
        activateTab(next[Math.min(index, next.length - 1)], opts);
        return next;
      });
    },
    [activeTabId],
  );

  const reorderTabs = useCallback((orderedIds: string[]) => {
    setOpenTabs((prev) => applyTabOrder(prev, orderedIds));
  }, []);

  const artifactIdSet = useMemo(
    () => new Set(options.artifacts.map((a) => a.id)),
    [options.artifacts],
  );
  const changesPathSet = useMemo(
    () => new Set(options.changes.map((c) => c.path)),
    [options.changes],
  );
  const visibleTabs = useMemo(
    () =>
      filterTabsByOwner(openTabs, options.resetKey).filter((tab) => {
        if (tab.kind === "preview")
          return !!options.browserUrl && tab.browserUrl === options.browserUrl;
        if (tab.kind === "artifact" && tab.artifactId)
          return artifactIdSet.has(tab.artifactId);
        if (tab.kind === "changes" && tab.artifactId)
          return changesPathSet.has(tab.artifactId);
        return true;
      }),
    [
      openTabs,
      options.resetKey,
      options.browserUrl,
      artifactIdSet,
      changesPathSet,
    ],
  );

  return {
    tabs: visibleTabs,
    activeTabId: visibleTabs.some((tab) => tab.id === activeTabId)
      ? activeTabId
      : undefined,
    setActiveTab,
    closeTab,
    reorderTabs,
  };
}

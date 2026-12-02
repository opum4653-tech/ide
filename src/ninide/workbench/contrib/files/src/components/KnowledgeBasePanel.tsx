/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { localize } from "@ninide/nls";
import { invoke, openOne } from "@ninide/platform/electron-api";
import { Skeleton } from "@ninide/ui-primitives";
import { searchKb, listKbProvidersWithStats, registerKbProvider, unregisterKbProvider, rebuildAllKbProviders, type KbEntry, type KbIndexStats } from "@ninide/files-kb/renderer";
import { createLocalKbProvider } from "@ninide/files-kb/renderer";
import { createElectronDirectoryReader, isElectronAvailable } from "@/lib/files/electronKbReader";

interface KnowledgeBasePanelProps {
   
  onOpen?: (entryId: string, url?: string) => void;
   
  onToast?: (msg: string) => void;
}

export function KnowledgeBasePanel({ onOpen, onToast }: KnowledgeBasePanelProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<KbEntry[]>([]);
  const [searching, setSearching] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [sources, setSources] = useState<Array<{ id: string; label: string; stats: KbIndexStats }>>([]);
  const [sourcesLoading, setSourcesLoading] = useState(true);
  const q = query.trim();
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve(invoke<string[]>("knowledge-sources:list")).then((storedRoots) => {
      const roots = Array.isArray(storedRoots) ? storedRoots : [];
      if (cancelled) return;
      for (const [index, root] of roots.entries()) {
        registerKbProvider(createLocalKbProvider(root, createElectronDirectoryReader(), { providerId: index === 0 ? "local" : `local:${encodeURIComponent(root)}`, label: localize("kb.localFolder", "Local Folder") }));
      }
      setRefreshKey((k) => k + 1);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, []);
   
  useEffect(() => {
    let cancelled = false;
    setSourcesLoading(true);
    void listKbProvidersWithStats().then((s) => {
      if (!cancelled) {
        setSources(s);
        setSourcesLoading(false);
      }
    }).catch(() => {
      if (!cancelled) setSourcesLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const addLocalFolder = async () => {
    if (!isElectronAvailable()) {
      onToast?.(localize("kb.desktopRequired", "Desktop runtime is required to add knowledge sources"));
      return;
    }
    try {
      const root = await openOne({ directory: true, multiple: false, title: localize("kb.selectFolderTitle", "Select Local Knowledge Folder") });
      if (!root) return;
      const storedSources = await Promise.resolve(invoke<string[]>("knowledge-sources:list")).catch(() => []);
      const sources = Array.isArray(storedSources) ? storedSources : [];
      const providerId = sources.length === 0 ? "local" : `local:${encodeURIComponent(root)}`;
      registerKbProvider(createLocalKbProvider(root, createElectronDirectoryReader(), { providerId, label: localize("kb.localFolder", "Local Folder") }));
      await invoke("knowledge-sources:save", { sources: [...new Set([...sources, root])] });
      setRefreshKey((k) => k + 1);
      onToast?.(localize("kb.sourceAdded", "Local knowledge source added"));
    } catch (e) {
      onToast?.(localize("kb.addFailed", "Add failed: {0}", String(e).replace(/^Error:\s*/, "")));
    }
  };

  const removeSource = (id: string) => {
    if (unregisterKbProvider(id)) {
      const encodedRoot = id.startsWith("local:") ? id.slice("local:".length) : undefined;
      void Promise.resolve(invoke<string[]>("knowledge-sources:list")).then((storedSources) => {
        const sources = Array.isArray(storedSources) ? storedSources : [];
        const root = encodedRoot ? decodeURIComponent(encodedRoot) : sources[0];
        if (!root) return;
        return invoke("knowledge-sources:save", { sources: sources.filter((source) => source !== root) });
      }).catch(() => undefined);
      setRefreshKey((k) => k + 1);
      onToast?.(localize("kb.sourceRemoved", "Knowledge source removed"));
    }
  };

  const [rebuilding, setRebuilding] = useState(false);
  const rebuildIndex = async () => {
    setRebuilding(true);
    try {
      const res = await rebuildAllKbProviders();
      setRefreshKey((k) => k + 1);
      const total = res.reduce((s, r) => s + (r.count ?? 0), 0);
      onToast?.(res.length > 0 ? localize("kb.reindexed", "Reindexed ({0} items)", total) : localize("kb.nothingToReindex", "No knowledge sources to reindex"));
    } catch (e) {
      onToast?.(localize("kb.reindexFailed", "Rebuild failed: {0}", String(e).replace(/^Error:\s*/, "")));
    } finally {
      setRebuilding(false);
    }
  };

  useEffect(() => {
    if (!q) {
      setResults([]);
      return;
    }
    let cancelled = false;
    setSearching(true);
    void searchKb(q)
      .then((r) => {
        if (!cancelled) setResults(r);
      })
      .finally(() => {
        if (!cancelled) setSearching(false);
      });
    return () => {
      cancelled = true;
    };
  }, [q]);

  return (
    <div className="kb-panel" role="region" aria-label={localize("kb.title", "Knowledge Base")}>
      <div className="kb-panel__head">
        <span className="kb-panel__title">{localize("kb.title", "Knowledge Base")}</span>
        <div className="kb-panel__head-right">
        <span className="kb-panel__sources">
          {sourcesLoading ? (
            <Skeleton width={72} height={12} borderRadius={4} />
          ) : sources.length > 0 ? (
            localize("kb.sourcesCount", "{0} sources", sources.length)
          ) : (
            localize("kb.noSources", "No knowledge sources configured")
          )}
        </span>
          <button
            type="button"
            className="kb-panel__add-btn"
            onClick={() => void addLocalFolder()}
            title={localize("kb.addLocalTitle", "Add a local folder as a knowledge source")}
          >
            {localize("kb.addLocalBtn", "+ Add Local Folder")}
          </button>
          {sources.length > 0 && (
            <button
              type="button"
              className="kb-panel__refresh-btn"
              onClick={() => void rebuildIndex()}
              disabled={rebuilding}
              title={localize("kb.refreshTitle", "Rescan all knowledge sources")}
            >
              {rebuilding ? localize("kb.rebuilding", "Rebuilding…") : localize("kb.refreshBtn", "Refresh Index")}
            </button>
          )}
        </div>
      </div>
      {null}
      {sourcesLoading && (
        <div className="kb-panel__sources-row" aria-busy="true">
          {[0, 1].map((i) => (
            <span key={i} className="kb-panel__source-chip">
              <Skeleton width={92} height={20} borderRadius={999} />
            </span>
          ))}
        </div>
      )}
      {sources.length > 0 && (
        <div className="kb-panel__sources-row">
          {sources.map((s) => (
            <span key={s.id} className="kb-panel__source-chip" title={s.label}>
              <span className="kb-panel__source-chip-label">{s.label}</span>
              <button
                type="button"
                className="kb-panel__source-chip-remove"
                onClick={() => removeSource(s.id)}
                aria-label={localize("kb.removeAria", "Remove knowledge source {0}", s.label)}
                title={localize("kb.removeTitle", "Remove this knowledge source")}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      {null}
      {sources.length > 0 && (
        <div className="kb-panel__index-status" aria-live="polite">
          <span className="kb-panel__index-count">
            {localize("kb.indexedFiles", "Indexed {0} files", sources.reduce((sum, s) => sum + (s.stats.fileCount ?? 0), 0))}
          </span>
          {(() => {
            const ts = sources
              .map((s) => s.stats.lastRebuiltAt)
              .filter((t): t is number => typeof t === "number")
              .sort((a, b) => b - a)[0];
            return ts ? (
              <span className="kb-panel__index-time">{localize("kb.lastUpdated", "Last updated {0}", formatRelativeTime(ts))}</span>
            ) : null;
          })()}
        </div>
      )}
      <input
        className="kb-panel__input"
        type="text"
        value={query}
        placeholder={localize("kb.searchPlaceholder", "Search knowledge base…")}
        onChange={(e) => setQuery(e.target.value)}
        aria-label={localize("kb.searchAria", "Search knowledge base")}
      />
      {q && (
        <ul className="kb-panel__list">
          {searching ? (
            <li className="kb-panel__empty kb-panel__empty--loading" aria-busy="true">
              <Skeleton width={120} height={13} borderRadius={4} />
            </li>
          ) : results.length === 0 ? (
            <li className="kb-panel__empty">{localize("kb.noResults", "No matching results")}</li>
          ) : (
            results.map((e) => (
              <li
                key={`${e.source}:${e.id}`}
                className="kb-panel__row"
              >
                {null}
                <button
                  type="button"
                  onClick={() => onOpen?.(e.id, e.url)}
                  title={e.url ?? e.title}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 2,
                    width: "100%",
                    padding: 0,
                    border: 0,
                    background: "none",
                    font: "inherit",
                    color: "inherit",
                    textAlign: "left",
                    cursor: "pointer",
                  }}
                >
                  <span className="kb-panel__row-source">{e.source}</span>
                  <span className="kb-panel__row-title">{e.title}</span>
                  {e.snippet && <span className="kb-panel__row-snippet">{e.snippet}</span>}
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

function formatRelativeTime(ts: number): string {
  const diff = Date.now() - ts;
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return localize("time.justNow", "just now");
  const min = Math.floor(sec / 60);
  if (min < 60) return localize("time.minutesAgo", "{0}m ago", min);
  const hr = Math.floor(min / 60);
  if (hr < 24) return localize("time.hoursAgo", "{0}h ago", hr);
  const day = Math.floor(hr / 24);
  if (day === 1) return localize("time.yesterday", "yesterday");
  if (day < 30) return localize("time.daysAgo", "{0}d ago", day);
  return new Date(ts).toLocaleDateString();
}

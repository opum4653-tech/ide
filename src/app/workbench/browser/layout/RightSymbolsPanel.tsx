/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useState } from "react";
import debounce from "lodash/debounce";
import path from "path-browserify";
import { Search } from "lucide-react";
import { SkeletonShapeBlock, WorkbenchWatermark } from "@app/primitives";
import { invoke } from "@app/platform/electronApi";
import { useWorkspaceTabsStore } from "@app/editor/workspaceTabsController";
import { useLiveStatusStore } from "@app/state/liveStatusStore";
import { useSessionStore } from "@app/state/sessionStore";
import type { RightToolMenuItem } from "./rightSidebarController";

interface SymbolEntry {
  file: string;
  name: string;
  kind: string;
  line: number;
  signature: string;
  rank: number;
}

export function RightSymbolsPanel({
  cwd,
  onMenuItemsChange,
}: {
  cwd?: string;
  onMenuItemsChange?: (items: readonly RightToolMenuItem[]) => void;
}) {
  const [query, setQuery] = useState("");
  const [symbols, setSymbols] = useState<SymbolEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const openFile = useWorkspaceTabsStore((s) => s.openFile);
  const fsVersion = useLiveStatusStore((s) => s.fsVersion);
  const artifactVersion = useSessionStore((s) => s.artifactVersion);

  const loadSymbols = useCallback(async () => {
    if (!cwd) {
      setSymbols([]);
      return;
    }
    setLoading(true);
    try {
      const res = await invoke<{ symbols?: SymbolEntry[] }>("repomap:symbols", {
        cwd,
        query: query.trim() || undefined,
        limit: 120,
      });
      setSymbols(res?.symbols ?? []);
    } catch {
      setSymbols([]);
    } finally {
      setLoading(false);
    }
  }, [cwd, query]);

  const debouncedLoad = useMemo(() => debounce(() => { void loadSymbols(); }, 180), [loadSymbols]);

  useEffect(() => {
    debouncedLoad();
    return () => debouncedLoad.cancel();
  }, [debouncedLoad, fsVersion, artifactVersion]);

  useEffect(() => {
    if (!onMenuItemsChange) return;
    onMenuItemsChange([
      {
        id: "reindex-symbols",
        label: loading ? "Indexing…" : "Re-index symbols",
        disabled: !cwd || loading,
        onSelect: () => void loadSymbols(),
      },
    ]);
  }, [cwd, loadSymbols, loading, onMenuItemsChange]);

  if (!cwd) {
    return (
      <WorkbenchWatermark
        surface="sidebar"
        compact
        subtitle="Open a trusted workspace folder to inspect PageRank-indexed symbols and modules."
      />
    );
  }

  return (
    <div className="right-panel-section" data-testid="right-symbols-panel">
      <div className="right-task-input-row">
        <div className="right-search-wrap">
          <Search size={13} aria-hidden="true" />
          <input
            type="text"
            className="right-panel-input"
            placeholder="Filter functions, classes, types…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      {loading && symbols.length === 0 ? (
        <SkeletonShapeBlock shape="entry-list" count={6} />
      ) : symbols.length === 0 ? (
        <WorkbenchWatermark
          surface="sidebar"
          compact
          subtitle="No matching symbols found."
        />
      ) : (
        <ul className="right-symbols-list">
          {symbols.map((sym, idx) => (
            <li key={`${sym.file}:${sym.line}:${sym.name}:${idx}`}>
              <button
                type="button"
                className="right-symbol-item"
                onClick={() => void openFile(sym.file, cwd, sym.line)}
                title={`${sym.file}:${sym.line}\n${sym.signature}`}
              >
                <span className="right-symbol-kind">{sym.kind}</span>
                <span className="right-symbol-name">{sym.name}</span>
                <span className="right-symbol-loc">
                  {path.basename(sym.file.replace(/\\/g, "/"))}:{sym.line}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

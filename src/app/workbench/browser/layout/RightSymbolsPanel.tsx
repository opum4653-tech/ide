/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useState } from "react";
import debounce from "lodash/debounce";
import path from "path-browserify";
import { RefreshCw, Search } from "lucide-react";
import { invoke } from "@app/platform/electron-api";
import { useWorkspaceTabsStore } from "@app/editor/workspaceTabsController";
import { useLiveStatusStore } from "@app/ui-state/live-status-store";
import { useSessionStore } from "@app/ui-state/session-store";

interface SymbolEntry {
  file: string;
  name: string;
  kind: string;
  line: number;
  signature: string;
  rank: number;
}

export function RightSymbolsPanel({ cwd }: { cwd?: string }) {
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

  if (!cwd) {
    return (
      <div className="app__right-sidebar-empty">
        Open a trusted workspace folder to inspect PageRank-indexed symbols and modules.
      </div>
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
        <button
          type="button"
          className="right-panel-icon-btn"
          onClick={() => void loadSymbols()}
          title="Re-index workspace RepoMap"
          aria-label="Re-index RepoMap"
        >
          <RefreshCw size={13} className={loading ? "spin" : ""} />
        </button>
      </div>

      {loading && symbols.length === 0 ? (
        <div className="right-panel-muted">Indexing workspace symbols…</div>
      ) : symbols.length === 0 ? (
        <div className="right-panel-muted">No matching symbols found.</div>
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

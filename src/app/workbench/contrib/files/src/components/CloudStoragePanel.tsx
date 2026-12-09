/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { Eye, Trash2 } from "lucide-react";
import { localize } from "@app/nls";
import { FileIcon } from "@/lib/files/fileIcons";
import { invoke, openOne } from "@app/platform/electron-api";
import { Select, Skeleton } from "@app/ui-primitives";
import {
  createLocalStorageProvider,
  listStorageProviders,
  getStorageProvider,
  registerStorageProvider,
  normalizePath,
  type StorageEntry,
} from "@app/platform/files/cloud-storage";

const localAdapter = {
  list: async (path: string, root: string) => invoke<Array<{ name: string; path: string; kind: "directory" | "file" | "other"; size: number }>>("shellfs:list-dir", { path, cwd: root }),
  readText: async (path: string, root: string) => invoke<string>("shellfs:read-text", { path, cwd: root }),
  writeText: async (path: string, content: string, root: string) => { await invoke("shellfs:write-text", { path, content, workspaceRoot: root }); return true; },
  remove: async (path: string, root: string) => { await invoke("shellfs:remove", { path, workspaceRoot: root }); return true; },
  makeDir: async (path: string, root: string) => { await invoke("shellfs:mkdir", { path, workspaceRoot: root }); return true; },
};

export function CloudStoragePanel({ onToast }: { onToast?: (msg: string) => void }) {
  const [providers, setProviders] = useState<Array<{ id: string; label: string }>>([]);
  const [selectedProvider, setSelectedProvider] = useState<string | null>(null);
  const [entries, setEntries] = useState<StorageEntry[]>([]);
  const [currentPath, setCurrentPath] = useState("/");
  const [loading, setLoading] = useState(false);
  const [providersLoading, setProvidersLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve(invoke<string[]>("storage-sources:list")).then((roots) => {
      for (const root of Array.isArray(roots) ? roots : []) registerStorageProvider(createLocalStorageProvider(root, localAdapter));
      if (!cancelled) setProviders(listStorageProviders());
    }).catch(() => {
      if (!cancelled) setProviders(listStorageProviders());
    }).finally(() => {
      if (!cancelled) setProvidersLoading(false);
    });
    return () => { cancelled = true; };
  }, []);

  const addLocalStorage = async () => {
    const root = await openOne({ directory: true, multiple: false, title: localize("cloudStorage.selectFolderTitle", "Select Local Storage Directory") });
    if (!root) return;
    registerStorageProvider(createLocalStorageProvider(root, localAdapter));
    const existing = await Promise.resolve(invoke<string[]>("storage-sources:list")).catch(() => []);
    await invoke("storage-sources:save", { sources: [...new Set([...(Array.isArray(existing) ? existing : []), root])] }).catch(() => undefined);
    setProviders(listStorageProviders());
    onToast?.(localize("cloudStorage.addedSource", "Local storage source added"));
  };

  const browse = async (providerId: string, path: string) => {
    const provider = getStorageProvider(providerId);
    if (!provider) return;
    setLoading(true);
    try {
      const list = await provider.list(normalizePath(path));
      setEntries(list.sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name) : a.isDir ? -1 : 1)));
      setCurrentPath(normalizePath(path));
    } catch (e) {
      onToast?.(localize("cloudStorage.browseFailed", "Browse failed: {0}", String(e).replace(/^Error:\s*/, "")));
      setEntries([]);
    } finally {
      setLoading(false);
    }
  };

  const selectProvider = (id: string) => {
    setSelectedProvider(id);
    void browse(id, "/");
  };

  const openEntry = (entry: StorageEntry) => {
    if (entry.isDir && selectedProvider) {
      void browse(selectedProvider, entry.path);
    }
  };

  const goUp = () => {
    if (!selectedProvider) return;
    const parts = currentPath.split("/").filter(Boolean);
    parts.pop();
    void browse(selectedProvider, "/" + parts.join("/"));
  };

  const deleteEntry = async (entry: StorageEntry) => {
    if (!selectedProvider) return;
    const provider = getStorageProvider(selectedProvider);
    if (!provider) return;
    try {
      await provider.delete(entry.path);
      onToast?.(localize("cloudStorage.deleted", "Deleted {0}", entry.name));
      void browse(selectedProvider, currentPath);
    } catch (e) {
      onToast?.(localize("cloudStorage.deleteFailed", "Delete failed: {0}", String(e).replace(/^Error:\s*/, "")));
    }
  };

  const readFile = async (entry: StorageEntry) => {
    if (!selectedProvider) return;
    const provider = getStorageProvider(selectedProvider);
    if (!provider) return;
    try {
      const content = await provider.readText(entry.path);
      if (content != null) {
        onToast?.(content.slice(0, 200));
      } else {
        onToast?.(localize("cloudStorage.emptyOrBinary", "(Empty file or binary)"));
      }
    } catch {
      onToast?.(localize("cloudStorage.readFailed", "Failed to read file"));
    }
  };

  return (
    <div className="storage-panel" role="region" aria-label={localize("cloudStorage.title", "Cloud Storage")}>
      <div className="storage-panel__head">
        <span className="storage-panel__title">{localize("cloudStorage.title", "Cloud Storage")}</span>
        {providersLoading ? (
          <Skeleton width={130} height={20} />
        ) : providers.length > 0 ? (
          <Select
            aria-label={localize("cloudStorage.selectSource", "Select storage source…")}
            value={selectedProvider ?? ""}
            onValueChange={(val) => selectProvider(val)}
            align="left"
          >
            <option value="">{localize("cloudStorage.selectSource", "Select storage source…")}</option>
            {providers.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </Select>
        ) : <span className="storage-panel__muted">{localize("cloudStorage.noSources", "No storage source configured")}</span>}
        <button type="button" onClick={() => void addLocalStorage()}>{localize("cloudStorage.addLocal", "+ Add Local Folder")}</button>
      </div>

      {null}
      {selectedProvider && (
        <div className="storage-panel__breadcrumb">
          {currentPath !== "/" && (
            <button type="button" onClick={goUp} className="storage-panel__up">{localize("cloudStorage.upDir", "Up")}</button>
          )}
          <span className="storage-panel__path">{currentPath}</span>
        </div>
      )}

      {null}
      {loading ? (
        <div className="storage-panel__loading" role="status" aria-busy="true">
          <Skeleton count={5} height={28} />
        </div>
      ) : selectedProvider && entries.length > 0 ? (
        <ul className="storage-panel__list">
          {entries.map((e) => (
            <li key={e.path} className={"storage-panel__entry" + (e.isDir ? " dir" : "")}>
              <FileIcon
                fileName={e.name}
                kind={e.isDir ? "directory" : "file"}
                className="storage-panel__entry-icon"
              />
              <button
                type="button"
                className="storage-panel__entry-name"
                onClick={() => openEntry(e)}
                title={e.isDir ? localize("cloudStorage.openFolder", "Open folder") : localize("cloudStorage.openFile", "Open {0}", e.name)}
              >
                {e.name}
              </button>
              {!e.isDir && e.size != null && (
                <span className="storage-panel__entry-size">{formatSize(e.size)}</span>
              )}
              {!e.isDir && (
                <div className="storage-panel__entry-actions">
                  <button type="button" onClick={() => void readFile(e)} title={localize("cloudStorage.readAction", "Read")}><Eye size={14} aria-hidden="true" /></button>
                  <button type="button" onClick={() => void deleteEntry(e)} title={localize("cloudStorage.deleteAction", "Delete")} className="danger"><Trash2 size={14} aria-hidden="true" /></button>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : selectedProvider && !loading ? (
        <div className="storage-panel__empty">{localize("cloudStorage.emptyFolder", "Empty directory")}</div>
      ) : null}
    </div>
  );
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${bytes}B`;
}

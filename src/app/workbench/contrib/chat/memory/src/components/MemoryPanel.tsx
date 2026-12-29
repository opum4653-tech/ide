/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useState } from "react";
import { DeleteIcon, EditToolIcon, SearchIcon } from "@app/primitives/icons";
import { Select, Skeleton, WorkbenchWatermark } from "@app/primitives";
import {
  createMemoryClient,
  type AppMemoryEntry,
  type AppMemoryScope,
} from "@app/contract/memoryClient";
import { useLocale } from "@app/locale/client";
import { useLiveStatusStore } from "@app/state/liveStatusStore";

export interface MemoryPanelProps {
   
  cwd?: string;
  onToast?: (message: string) => void;

  invoke: (channel: string, payload?: unknown) => Promise<unknown>;
}

type ScopeFilter = AppMemoryScope | "all";

export function MemoryPanel({ cwd, onToast, invoke }: MemoryPanelProps) {
  const locale = useLocale();
  const memory = useMemo(() => createMemoryClient(invoke as never), [invoke]);
  const [entries, setEntries] = useState<AppMemoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<ScopeFilter>("all");
  const [draftTitle, setDraftTitle] = useState("");
  const [draftBody, setDraftBody] = useState("");
  const [draftScope, setDraftScope] = useState<AppMemoryScope>("user");
  const [editingId, setEditingId] = useState<string | null>(null);
  const memoryVersion = useLiveStatusStore((s) => s.memoryVersion);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
       
      setEntries(await memory.list({ cwd, query: query.trim() || undefined }));
    } catch (error) {
      onToast?.(locale.t("memory.listFailed", { message: String(error).replace(/^Error:\s*/, "") }));
    } finally {
      setLoading(false);
    }
  }, [memory, cwd, query, onToast]);

  useEffect(() => {
    void reload();
  }, [reload, memoryVersion]);

  const visible = useMemo(
    () => (scope === "all" ? entries : entries.filter((entry) => entry.scope === scope)),
    [entries, scope],
  );

  const handleAdd = useCallback(async () => {
    const title = draftTitle.trim();
    if (!title) return;
    try {
      await memory.add({
        title,
        body: draftBody.trim() || title,
        scope: draftScope,
        ...(draftScope === "workspace" ? { cwd } : {}),
      });
      setDraftTitle("");
      setDraftBody("");
      await reload();
    } catch (error) {
      onToast?.(locale.t("memory.addFailed", { message: String(error).replace(/^Error:\s*/, "") }));
    }
  }, [memory, draftTitle, draftBody, draftScope, cwd, reload, onToast]);

  const handleDelete = useCallback(
    async (entry: AppMemoryEntry) => {
      try {
        await memory.remove(entry.id);
        await reload();
      } catch (error) {
        onToast?.(locale.t("memory.deleteFailed", { message: String(error).replace(/^Error:\s*/, "") }));
      }
    },
    [memory, reload, onToast],
  );

  const handleRename = useCallback(
    async (entry: AppMemoryEntry, title: string) => {
      const next = title.trim();
      if (!next || next === entry.title) {
        setEditingId(null);
        return;
      }
      try {
        await memory.update(entry.id, { title: next });
        await reload();
      } catch (error) {
        onToast?.(locale.t("memory.updateFailed", { message: String(error).replace(/^Error:\s*/, "") }));
      } finally {
        setEditingId(null);
      }
    },
    [memory, reload, onToast],
  );

  return (
    <section className="memory-panel" aria-label={locale.t("memory.title")}>
      <header className="memory-panel__head">
        <div className="memory-panel__title" aria-label={locale.t("memory.title")}>{locale.t("memory.title")}</div>
        <p className="memory-panel__hint">{locale.t("memory.subtitle")}</p>
      </header>

      <div className="memory-panel__filters">
        <label className="memory-panel__search">
          <SearchIcon size="sm" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={locale.t("memory.searchPlaceholder")}
            aria-label={locale.t("memory.searchPlaceholder")}
          />
        </label>
        <Select
          value={scope}
          onValueChange={(val) => setScope(val as ScopeFilter)}
          aria-label={locale.t("memory.scopeAll")}
        >
          <option value="all">{locale.t("memory.scopeAll")}</option>
          <option value="user">{locale.t("memory.writeUser")}</option>
          <option value="workspace">{locale.t("memory.writeWorkspace")}</option>
        </Select>
      </div>

      <div className="memory-panel__composer">
        <input
          value={draftTitle}
          onChange={(event) => setDraftTitle(event.target.value)}
          placeholder={locale.t("memory.composerTitle")}
          aria-label={locale.t("memory.composerTitle")}
        />
        <textarea
          value={draftBody}
          onChange={(event) => setDraftBody(event.target.value)}
          placeholder={locale.t("memory.composerBody")}
          aria-label={locale.t("memory.composerBody")}
          rows={2}
        />
        <div className="memory-panel__composer-row">
          <Select
            value={draftScope}
            onValueChange={(val) => setDraftScope(val as AppMemoryScope)}
            aria-label={locale.t("memory.writeUser")}
            align="left"
          >
            <option value="user">{locale.t("memory.writeUser")}</option>
            <option value="workspace">{locale.t("memory.writeWorkspace")}</option>
          </Select>
          <button type="button" onClick={() => void handleAdd()} disabled={!draftTitle.trim() || loading}>
            {locale.t("memory.add")}
          </button>
        </div>
      </div>

      <p className="memory-panel__count" data-testid="memory-panel-count">
        {loading ? <Skeleton inline width={90} height={13} borderRadius={4} /> : locale.t("memory.count", { count: String(visible.length) })}
      </p>

      <ul className="memory-panel__list" aria-busy={loading && visible.length === 0}>
        {loading && visible.length === 0
          ? Array.from({ length: 4 }, (_, index) => (
              <li key={index} className="memory-panel__item" aria-hidden="true">
                <div className="memory-panel__item-head">
                  <Skeleton inline width={index % 2 === 0 ? 180 : 144} height={13} borderRadius={4} />
                  <Skeleton inline width={56} height={18} borderRadius={999} />
                </div>
                <Skeleton inline width={index % 2 === 0 ? "82%" : "68%"} height={11} borderRadius={4} />
              </li>
            ))
          : visible.map((entry) => (
          <li key={entry.id} className="memory-panel__item" data-testid={`memory-item-${entry.id}`}>
            <div className="memory-panel__item-head">
              {editingId === entry.id ? (
                <input
                  autoFocus
                  defaultValue={entry.title}
                  aria-label={locale.t("memory.composerTitle")}
                  onBlur={(event) => void handleRename(entry, event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void handleRename(entry, (event.target as HTMLInputElement).value);
                    if (event.key === "Escape") setEditingId(null);
                  }}
                />
              ) : (
                <strong>{entry.title}</strong>
              )}
              <span className={`memory-panel__badge memory-panel__badge--${entry.scope}`}>
                {entry.scope === "user" ? locale.t("memory.scopeBadgeUser") : locale.t("memory.scopeBadgeWorkspace")}
              </span>
              <button
                type="button"
                aria-label={locale.t("memory.renameAria", { title: entry.title })}
                onClick={() => setEditingId(entry.id)}
              >
                <EditToolIcon size="sm" />
              </button>
              <button
                type="button"
                aria-label={locale.t("memory.deleteAria", { title: entry.title })}
                onClick={() => void handleDelete(entry)}
              >
                <DeleteIcon size="sm" />
              </button>
            </div>
            {entry.body && entry.body !== entry.title ? <p className="memory-panel__body">{entry.body}</p> : null}
            {entry.tags.length > 0 ? (
              <div className="memory-panel__tags">
                {entry.tags.map((tag) => (
                  <span key={tag} className="memory-panel__tag">#{tag}</span>
                ))}
              </div>
            ) : null}
          </li>
          ))}
      </ul>

      {!loading && visible.length === 0 ? (
        <div className="memory-panel__empty" data-testid="memory-panel-empty">
          <WorkbenchWatermark
            surface="panel"
            compact
            subtitle={query.trim() ? locale.t("memory.emptySearch") : locale.t("memory.empty")}
          />
        </div>
      ) : null}
    </section>
  );
}

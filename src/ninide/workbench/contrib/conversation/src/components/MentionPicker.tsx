/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createPortal } from "react-dom";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Skeleton } from "@ninide/ui-primitives";
import { FileIcon } from "@/lib/files/fileIcons";
import {
  queryContextMentions,
  workspaceSearch,
  type ContextMentionHit,
  type NinIDEWorkspaceHit,
} from "@ninide/ui-contract/pi-client";

type MentionEntry = (NinIDEWorkspaceHit | ContextMentionHit) & { detail?: string };

export interface MentionPickerProps {
  open: boolean;
   
  query: string;
   
  cwd: string;
   
  anchorRect?: DOMRect | null;
  onSelect: (hit: NinIDEWorkspaceHit) => void;
  onDismiss: () => void;
}

export const MentionPicker = memo(function MentionPicker({
  open,
  query,
  cwd,
  anchorRect,
  onSelect,
  onDismiss,
}: MentionPickerProps) {
  const [hits, setHits] = useState<MentionEntry[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const reqRef = useRef(0);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open || !cwd) {
      setHits([]);
      return;
    }
    const ticket = ++reqRef.current;
    setLoading(true);
    const trimmed = query.trim().toLowerCase();
    const isScopedProvider = /^(sym:|symbol:|git|prob|err|diag|term)/.test(trimmed);
    const promises: [
      Promise<ContextMentionHit[]>,
      Promise<{ hits: NinIDEWorkspaceHit[] }>,
    ] = [
      queryContextMentions(query, cwd).catch(() => []),
      isScopedProvider
        ? Promise.resolve({ hits: [] })
        : workspaceSearch(query, cwd, { limit: 25 }).catch(() => ({ hits: [] })),
    ];
    void Promise.all(promises)
      .then(([ctxHits, wsRes]) => {
        if (ticket !== reqRef.current) return;
        const seen = new Set<string>();
        const merged: MentionEntry[] = [];
        for (const h of [...ctxHits, ...wsRes.hits]) {
          const key = `${h.kind}:${h.absPath}:${h.path}`;
          if (seen.has(key)) continue;
          seen.add(key);
          merged.push(h);
        }
        setHits(merged);
        setActiveIndex(0);
        setLoading(false);
      })
      .catch(() => {
        if (ticket !== reqRef.current) return;
        setHits([]);
        setLoading(false);
      });
  }, [open, query, cwd]);

  useEffect(() => {
    if (!open) {
      setHits([]);
      setActiveIndex(0);
    }
  }, [open]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (hits.length === 0) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((i) => (i + 1) % hits.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((i) => (i - 1 + hits.length) % hits.length);
      } else if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        const hit = hits[activeIndex];
        if (hit) onSelect(hit as NinIDEWorkspaceHit);
      } else if (e.key === "Escape") {
        e.preventDefault();
        onDismiss();
      }
    },
    [hits, activeIndex, onSelect, onDismiss],
  );

  useEffect(() => {
    if (!open) return;
    (window as Window & { __ninideMentionKeyDown?: (e: KeyboardEvent) => void }).__ninideMentionKeyDown = (e) => handleKeyDown(e as unknown as React.KeyboardEvent);
    return () => {
      delete (window as Window & { __ninideMentionKeyDown?: (e: KeyboardEvent) => void }).__ninideMentionKeyDown;
    };
  }, [open, handleKeyDown]);

  useEffect(() => {
    if (!listRef.current) return;
    const item = listRef.current.querySelector(`[data-idx="${activeIndex}"]`) as HTMLElement | null;
    if (item) item.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const style = useMemo<React.CSSProperties>(() => {
    if (!anchorRect) return { display: "none" };
    return {
      position: "fixed",
      bottom: Math.max(8, window.innerHeight - anchorRect.top + 8),
      top: "auto",
      left: anchorRect.left,
      width: anchorRect.width,
      maxHeight: Math.min(320, Math.max(120, anchorRect.top - 16)),
      zIndex: 1100,
    };
  }, [anchorRect]);

  if (!open) return null;

  return createPortal(
    <div
      className="composer-suggestion-menu"
      style={style}
      role="listbox"
      aria-label="Workspace search"
    >
      <div className="composer-suggestion-menu__list" ref={listRef}>
        {loading && hits.length === 0 && (
          <div className="composer-suggestion-menu__empty" role="status" aria-busy="true">
            <Skeleton count={4} height={24} />
          </div>
        )}
        {hits.length === 0 && !loading && (
          <div className="composer-suggestion-menu__empty">No matches found</div>
        )}
        {hits.map((hit, i) => {
          const name = hit.path.replace(/\\/g, "/").split("/").pop() || hit.path;
          return (
            <button
              key={hit.absPath}
              type="button"
              data-idx={i}
              role="option"
              aria-selected={i === activeIndex}
              className={
                "composer-suggestion-menu__item" +
                (i === activeIndex ? " composer-suggestion-menu__item--active" : "")
              }
              onMouseEnter={() => setActiveIndex(i)}
              onClick={() => onSelect(hit as NinIDEWorkspaceHit)}
            >
              <FileIcon
                fileName={hit.kind === "file" || hit.kind === "folder" ? name : `${hit.kind}.ts`}
                kind={hit.kind === "folder" ? "directory" : "file"}
              />
              <span className="composer-suggestion-menu__primary">{name}</span>
              <span className="composer-suggestion-menu__secondary">{hit.detail ?? hit.path}</span>
              <span className="composer-suggestion-menu__meta">{hit.kind}</span>
            </button>
          );
        })}
      </div>
    </div>,
    document.body,
  );
});

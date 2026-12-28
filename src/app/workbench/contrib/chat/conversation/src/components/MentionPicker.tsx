/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import path from "path-browserify";
import { Command } from "cmdk";
import { Skeleton } from "@app/primitives";
import { FileIcon } from "@/lib/files/fileIcons";
import {
  queryContextMentions,
  workspaceSearch,
  type ContextMentionHit,
  type AppWorkspaceHit,
} from "@app/contract/ninsorAgentClient";

type MentionEntry = (AppWorkspaceHit | ContextMentionHit) & { detail?: string };

export interface MentionPickerProps {
  open: boolean;
  query: string;
  cwd: string;
  anchorRect?: DOMRect | null;
  keyDownHandlerRef?: React.MutableRefObject<((e: KeyboardEvent) => void) | null>;
  onSelect: (hit: AppWorkspaceHit) => void;
  onDismiss: () => void;
}

export const MentionPicker = memo(function MentionPicker({
  open,
  query,
  cwd,
  anchorRect,
  keyDownHandlerRef,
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
      Promise<{ hits: AppWorkspaceHit[] }>,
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
        if (hit) onSelect(hit as AppWorkspaceHit);
      } else if (e.key === "Escape") {
        e.preventDefault();
        onDismiss();
      }
    },
    [hits, activeIndex, onSelect, onDismiss],
  );

  useEffect(() => {
    if (!open || !keyDownHandlerRef) return;
    keyDownHandlerRef.current = (e: KeyboardEvent) => handleKeyDown(e as unknown as React.KeyboardEvent);
    return () => {
      keyDownHandlerRef.current = null;
    };
  }, [open, keyDownHandlerRef, handleKeyDown]);

  useEffect(() => {
    if (!listRef.current) return;
    const item = listRef.current.querySelector(`[data-idx="${activeIndex}"]`) as HTMLElement | null;
    if (item) item.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const virtualAnchorRef = useMemo(
    () => ({
      current: {
        getBoundingClientRect: () => anchorRect ?? new DOMRect(),
      },
    }),
    [anchorRect],
  );

  if (!open || !anchorRect) return null;

  return (
    <Popover.Root open={open} onOpenChange={(next) => { if (!next) onDismiss(); }}>
      <Popover.Anchor virtualRef={virtualAnchorRef} />
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={8}
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
          style={{ width: anchorRect.width, zIndex: 1100, outline: "none" }}
        >
          <Command
            className="composer-suggestion-menu"
            style={{ maxHeight: "var(--radix-popover-content-available-height, 320px)" }}
            shouldFilter={false}
            value={hits[activeIndex]?.absPath ?? ""}
            onValueChange={(val) => {
              const idx = hits.findIndex((h) => h.absPath === val);
              if (idx >= 0) setActiveIndex(idx);
            }}
            label="Workspace search"
          >
            <Command.List className="composer-suggestion-menu__list" ref={listRef} label="Workspace search">
              {loading && hits.length === 0 && (
                <div className="composer-suggestion-menu__empty" role="status" aria-busy="true">
                  <Skeleton count={4} height={24} />
                </div>
              )}
              {hits.length === 0 && !loading && (
                <Command.Empty className="composer-suggestion-menu__empty">No matches found</Command.Empty>
              )}
              {hits.map((hit, i) => {
                const name = path.basename(hit.path.replace(/\\/g, "/")) || hit.path;
                return (
                  <Command.Item
                    key={hit.absPath}
                    value={hit.absPath}
                    data-idx={i}
                    className={
                      "composer-suggestion-menu__item" +
                      (i === activeIndex ? " composer-suggestion-menu__item--active" : "")
                    }
                    onMouseEnter={() => setActiveIndex(i)}
                    onSelect={() => onSelect(hit as AppWorkspaceHit)}
                  >
                    <FileIcon
                      fileName={hit.kind === "file" || hit.kind === "folder" ? name : `${hit.kind}.ts`}
                      kind={hit.kind === "folder" ? "directory" : "file"}
                    />
                    <span className="composer-suggestion-menu__primary">{name}</span>
                    <span className="composer-suggestion-menu__secondary">{hit.detail ?? hit.path}</span>
                    <span className="composer-suggestion-menu__meta">{hit.kind}</span>
                  </Command.Item>
                );
              })}
            </Command.List>
          </Command>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
});

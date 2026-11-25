 













import { createPortal } from "react-dom";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FileTextIcon, FolderIcon, AtIcon } from "@ninide/ui-primitives/icons";
import { Skeleton } from "@ninide/ui-primitives";
import { workspaceSearch, type NinIDEWorkspaceHit } from "@/lib/agent/pi-client";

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
  const [hits, setHits] = useState<NinIDEWorkspaceHit[]>([]);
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
    void workspaceSearch(query, cwd, { limit: 30 })
      .then((res) => {
        if (ticket !== reqRef.current) return;  
        setHits(res.hits);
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
        if (hit) onSelect(hit);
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
      top: anchorRect.top - 340,
      left: anchorRect.left,
      zIndex: 1100,
    };
  }, [anchorRect]);

  if (!open) return null;

  return createPortal(
    <div className="mention-picker" style={style} role="listbox" aria-label="Workspace search">
      <div className="mention-picker__header">
        <span className="mention-picker__icon" aria-hidden="true">
          <AtIcon size="sm" />
        </span>
        <span className="mention-picker__query">
          {query || "Search files / folders"}
        </span>
        {loading && <span className="mention-picker__loading" aria-label="Searching"><Skeleton width={64} /></span>}
      </div>
      <div className="mention-picker__list" ref={listRef}>
        {loading && hits.length === 0 && (
          <div className="mention-picker__loading" role="status" aria-busy="true">
            <Skeleton count={4} height={22} />
          </div>
        )}
        {hits.length === 0 && !loading && (
          <div className="mention-picker__empty">No matches found</div>
        )}
        {hits.map((hit, i) => (
          <button
            key={hit.absPath}
            type="button"
            data-idx={i}
            role="option"
            aria-selected={i === activeIndex}
            className={
              "mention-picker__item" + (i === activeIndex ? " mention-picker__item--active" : "")
            }
            onMouseEnter={() => setActiveIndex(i)}
            onClick={() => onSelect(hit)}
          >
            <span className="mention-picker__kind-icon" aria-hidden="true">
              {hit.kind === "folder" ? <FolderIcon size="sm" /> : <FileTextIcon size="sm" />}
            </span>
            <span className="mention-picker__path">{hit.path}</span>
            <span className="mention-picker__kind">{hit.kind}</span>
          </button>
        ))}
      </div>
      <div className="mention-picker__footer">
        <span><kbd>↑↓</kbd> Navigate</span>
        <span><kbd>Enter</kbd> Select</span>
        <span><kbd>Esc</kbd> Close</span>
      </div>
    </div>,
    document.body,
  );
});

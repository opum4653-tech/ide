/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  horizontalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { Globe, X } from "lucide-react";
import { DropdownMenu } from "@app/ui-primitives";
import { ChevronDownIcon } from "@app/ui-primitives/icons";
import { IS_MACOS } from "@app/platform/platform";
import type { UnifiedTab } from "@/lib/ui/useUnifiedTabs";
import { FileIcon } from "@/lib/files/fileIcons";
import { cx } from "../../controller/cx";
import styles from "../../styles/ArtifactTabsBar.module.css";

function pickTabIcon(tab: UnifiedTab) {
  if (tab.kind === "preview") return <Globe size={14} aria-hidden="true" />;
  const name =
    tab.kind === "file"
      ? (tab.filePath ?? tab.label)
      : tab.kind === "artifact"
        ? (tab.subtitle ?? tab.label)
        : tab.label;
  return <FileIcon fileName={name} />;
}

function SortableArtifactTab({
  tab,
  active,
  draggable,
  orderedIds,
  tabRefs,
  onSelect,
  onClose,
}: {
  tab: UnifiedTab;
  active: boolean;
  draggable: boolean;
  orderedIds: readonly string[];
  tabRefs: React.MutableRefObject<Map<string, HTMLElement>>;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: tab.id,
    disabled: !draggable,
  });

  const combinedRef = useCallback(
    (node: HTMLDivElement | null) => {
      setNodeRef(node);
      if (node) tabRefs.current.set(tab.id, node);
      else tabRefs.current.delete(tab.id);
    },
    [setNodeRef, tab.id, tabRefs],
  );

  return (
    <div
      ref={combinedRef}
      style={{
        transform: transform ? `translate3d(${transform.x}px, 0, 0)` : undefined,
        transition,
        opacity: isDragging ? 0.65 : undefined,
      }}
      className={
        "artifact-tab" +
        (active ? " artifact-tab--active" : "") +
        (draggable ? " artifact-tab--draggable" : "")
      }
      onClick={() => onSelect(tab.id)}
      onMouseDown={(e) => {
        if (e.button === 1) e.preventDefault();
      }}
      onAuxClick={(e) => {
        if (e.button === 1) onClose(tab.id);
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(tab.id);
          return;
        }
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") return;
        const cur = orderedIds.indexOf(tab.id);
        if (cur < 0) return;
        const next =
          e.key === "Home" ? 0
          : e.key === "End" ? orderedIds.length - 1
          : (cur + (e.key === "ArrowRight" ? 1 : -1) + orderedIds.length) % orderedIds.length;
        const nextId = orderedIds[next];
        if (!nextId) return;
        e.preventDefault();
        onSelect(nextId);
        tabRefs.current.get(nextId)?.focus();
      }}
      {...(draggable ? attributes : {})}
      {...(draggable ? listeners : {})}
      role="tab"
      tabIndex={0}
      aria-selected={active}
      title={tab.subtitle ?? tab.label}
    >
      <span className="artifact-tab__icon">{pickTabIcon(tab)}</span>
      <span className="artifact-tab__name">{tab.label}</span>
      <button
        type="button"
        className="artifact-tab__close"
        onClick={(e) => {
          e.stopPropagation();
          onClose(tab.id);
        }}
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        aria-label="Close tab"
      >
        <X size={12} strokeWidth={2} aria-hidden="true" />
      </button>
    </div>
  );
}

export function ArtifactTabsBar({
  tabs,
  activeTabId,
  onSelect,
  onClose,
  onReorder,
  overflowMenu = true,
}: {
  tabs: UnifiedTab[];
  activeTabId?: string;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onReorder?: (orderedIds: string[]) => void;
  overflowMenu?: boolean;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef(new Map<string, HTMLElement>());
  const [overflowing, setOverflowing] = useState(false);
  const [overflowOpen, setOverflowOpen] = useState(false);

  const isEmpty = tabs.length === 0;
  const orderedIds = useMemo(() => tabs.map((t) => t.id), [tabs]);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));

  useEffect(() => {
    if (!activeTabId) return;
    tabRefs.current.get(activeTabId)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeTabId, tabs]);

  useEffect(() => {
    const node = listRef.current;
    if (!node) return;
    const measure = () => setOverflowing(node.scrollWidth - node.clientWidth > 1);
    measure();
    node.addEventListener("scroll", measure, { passive: true });
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    observer?.observe(node);
    window.addEventListener("resize", measure);
    return () => {
      node.removeEventListener("scroll", measure);
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [isEmpty, tabs]);

  useEffect(() => {
    const node = listRef.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      const maxScroll = node.scrollWidth - node.clientWidth;
      if (maxScroll <= 0) return;
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (delta === 0) return;
      const next = Math.min(Math.max(node.scrollLeft + delta, 0), maxScroll);
      if (next === node.scrollLeft) return;
      event.preventDefault();
      node.scrollLeft = next;
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, [isEmpty]);

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event;
      if (!over || active.id === over.id || !onReorder) return;
      const oldIndex = orderedIds.indexOf(String(active.id));
      const newIndex = orderedIds.indexOf(String(over.id));
      if (oldIndex < 0 || newIndex < 0) return;
      onReorder(arrayMove(orderedIds, oldIndex, newIndex));
      onSelect(String(active.id));
    },
    [onReorder, onSelect, orderedIds],
  );

  const showOverflow = overflowMenu && overflowing && tabs.length > 1;
  if (tabs.length === 0) return null;

  return (
    <div
      className="artifact-tabs"
      role="tablist"
      {...(IS_MACOS ? { "data-app-drag": true } : {})}
    >
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={orderedIds} strategy={horizontalListSortingStrategy}>
          <div
            ref={listRef}
            className="artifact-tabs__list"
            {...(IS_MACOS ? { "data-app-drag": true } : {})}
          >
            {tabs.map((tab) => (
              <SortableArtifactTab
                key={tab.id}
                tab={tab}
                active={tab.id === activeTabId}
                draggable={Boolean(onReorder) && tabs.length > 1}
                orderedIds={orderedIds}
                tabRefs={tabRefs}
                onSelect={onSelect}
                onClose={onClose}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>
      {showOverflow ? (
        <div className={cx("artifact-tabs__overflow", styles.overflow)} data-app-nodrag>
          <DropdownMenu
            open={overflowOpen}
            onOpenChange={setOverflowOpen}
            onClose={() => setOverflowOpen(false)}
            preferredPosition="below"
            align="right"
            role="menu"
            ariaLabel="All tabs"
            className={styles.overflowMenu}
            trigger={
              <button
                type="button"
                className={styles.overflowButton}
                aria-label="Show all tabs"
                aria-haspopup="menu"
                aria-expanded={overflowOpen}
                title="Show all tabs"
              >
                <ChevronDownIcon size="sm" />
              </button>
            }
          >
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="menuitem"
                className={cx(
                  "app-dropdown__item",
                  styles.overflowItem,
                  tab.id === activeTabId && styles.overflowItemActive,
                )}
                title={tab.subtitle ?? tab.label}
                onClick={() => {
                  setOverflowOpen(false);
                  onSelect(tab.id);
                }}
              >
                <span className={styles.overflowIcon}>{pickTabIcon(tab)}</span>
                <span className={styles.overflowLabel}>{tab.label}</span>
              </button>
            ))}
          </DropdownMenu>
        </div>
      ) : null}
    </div>
  );
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Fragment, useCallback, useMemo, useRef, useState, useId, type ReactNode } from "react";
import * as ContextMenu from "@radix-ui/react-context-menu";
import { useVirtualizer } from "@tanstack/react-virtual";
import { localize } from "@app/nls";
import {
  ancestorsOf,
  canDrop,
  flattenTree,
  moveNode,
  rangeSelect,
  type TreeNode,
  type TreeNodeId,
} from "../lib/treeUtils";
import { Skeleton } from "@app/primitives";
import { FileTreeRow } from "./FileTreeRow";
import styles from "../styles/FileTree.module.css";

const ROW_HEIGHT = 28;
const OVERSCAN = 8;

export interface FileTreeContextMenuItem {
  label: string;
  onSelect(): void;
  danger?: boolean;
  disabled?: boolean;
  separatorBefore?: boolean;
}

export interface FileTreeProps {
  nodes: TreeNode[];
   
  expandedIds?: ReadonlySet<TreeNodeId>;
  onExpandedChange?(next: Set<TreeNodeId>): void;
   
  selectedIds?: ReadonlySet<TreeNodeId>;
  onSelectionChange?(next: Set<TreeNodeId>): void;

  onSelect?(node: TreeNode, e: React.MouseEvent): void;
  onOpen?(node: TreeNode): void;
   
  onMove?(source: TreeNode, target: TreeNode): void;

  dragEnabled?: boolean;
   
  renderContextMenu?(node: TreeNode): FileTreeContextMenuItem[];
   
  renderBadge?(node: TreeNode): ReactNode;

  className?: string;

  height?: number | string;
  emptyLabel?: string;
  /** Renders layout-matched skeleton rows instead of the empty label while the tree loads. */
  loading?: boolean;
}

export function FileTree({
  nodes,
  expandedIds,
  onExpandedChange,
  selectedIds,
  onSelectionChange,
  onSelect,
  onOpen,
  onMove,
  dragEnabled = true,
  renderContextMenu,
  renderBadge,
  className,
  height = "100%",
  emptyLabel = localize("filesTree.empty", "No files"),
  loading = false,
}: FileTreeProps) {
   
  const [internalExpanded, setInternalExpanded] = useState<Set<TreeNodeId>>(
    () => new Set(),
  );
  const [internalSelected, setInternalSelected] = useState<Set<TreeNodeId>>(
    () => new Set(),
  );
  const expanded = expandedIds ?? internalExpanded;
  const selected = selectedIds ?? internalSelected;

  const setExpanded = useCallback(
    (updater: (prev: ReadonlySet<TreeNodeId>) => Set<TreeNodeId>) => {
      if (expandedIds === undefined) setInternalExpanded(updater);
      onExpandedChange?.(updater(expanded));
    },
    [expandedIds, expanded, onExpandedChange],
  );
  const setSelected = useCallback(
    (updater: (prev: ReadonlySet<TreeNodeId>) => Set<TreeNodeId>) => {
      if (selectedIds === undefined) setInternalSelected(updater);
      onSelectionChange?.(updater(selected));
    },
    [selectedIds, selected, onSelectionChange],
  );

  const scrollRef = useRef<HTMLDivElement | null>(null);

  const visible = useMemo(
    () => flattenTree(nodes, expanded),
    [nodes, expanded],
  );

  const rowVirtualizer = useVirtualizer({
    count: visible.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: OVERSCAN,
    getItemKey: (index) => visible[index]?.node.id ?? index,
  });

  const totalHeight = rowVirtualizer.getTotalSize();
  const virtualRows = rowVirtualizer.getVirtualItems();

  const anchorRef = useRef<TreeNodeId | null>(null);
  const [focusedId, setFocusedId] = useState<TreeNodeId | null>(null);

  const treeId = useId();
  const rowDomId = useCallback(
    (id: TreeNodeId) => `${treeId}-item-${id}`,
    [treeId],
  );

  const toggleExpand = useCallback(
    (id: TreeNodeId) => {
      setExpanded((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    },
    [setExpanded],
  );

  const handleRowClick = useCallback(
    (node: TreeNode, e: React.MouseEvent) => {
      const isMeta = e.metaKey || e.ctrlKey;
      const isShift = e.shiftKey;

      const anchor = anchorRef.current;
      anchorRef.current = node.id;
      setFocusedId(node.id);

      if (isShift && anchor) {
        const range = rangeSelect(visible, anchor, node.id);
        if (range.size === 0) {
          range.add(node.id);
        }
        setSelected(() => range);
      } else if (isMeta) {
        setSelected((prev) => {
          const next = new Set(prev);
          if (next.has(node.id)) next.delete(node.id);
          else next.add(node.id);
          return next;
        });
      } else {
        setSelected(() => new Set([node.id]));
      }
      onSelect?.(node, e);
    },
    [visible, setSelected, onSelect],
  );

  const handleChevronClick = useCallback(
    (node: TreeNode, e: React.MouseEvent) => {
      e.stopPropagation();
      if (node.kind === "dir") toggleExpand(node.id);
    },
    [toggleExpand],
  );

  const handleDoubleClick = useCallback(
    (node: TreeNode) => {
      if (node.kind === "dir") toggleExpand(node.id);
      else onOpen?.(node);
    },
    [toggleExpand, onOpen],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (visible.length === 0) return;
      const currentIdx = focusedId
        ? visible.findIndex((v) => v.node.id === focusedId)
        : -1;
      const current = currentIdx >= 0 ? visible[currentIdx] : null;

      const moveFocus = (nextIdx: number) => {
        const clamped = Math.max(0, Math.min(visible.length - 1, nextIdx));
        const nextNode = visible[clamped].node;
        setFocusedId(nextNode.id);
        setSelected(() => new Set([nextNode.id]));
         
        const el = scrollRef.current;
        if (el) {
          rowVirtualizer.scrollToIndex(clamped, { align: "auto" });
        }
      };

      switch (e.key) {
        case "ArrowDown":
          e.preventDefault();
          moveFocus(currentIdx + 1);
          break;
        case "ArrowUp":
          e.preventDefault();
          moveFocus(currentIdx - 1);
          break;
        case "ArrowRight":
          if (current?.node.kind === "dir" && !expanded.has(current.node.id)) {
            e.preventDefault();
            toggleExpand(current.node.id);
          } else if (current) {
            e.preventDefault();
            moveFocus(currentIdx + 1);
          }
          break;
        case "ArrowLeft":
          if (current?.node.kind === "dir" && expanded.has(current.node.id)) {
            e.preventDefault();
            toggleExpand(current.node.id);
          } else if (current) {
            e.preventDefault();
             
            const chain = ancestorsOf(nodes, current.node.id);
            const parent = chain[chain.length - 1];
            if (parent) moveFocus(visible.findIndex((v) => v.node.id === parent.id));
          }
          break;
        case "Home":
          e.preventDefault();
          moveFocus(0);
          break;
        case "End":
          e.preventDefault();
          moveFocus(visible.length - 1);
          break;
        case "Enter":
          if (current) {
            e.preventDefault();
            if (current.node.kind === "dir") toggleExpand(current.node.id);
            else onOpen?.(current.node);
          }
          break;
        case " ":
          if (current) {
            e.preventDefault();
            setSelected((prev) => {
              const next = new Set(prev);
              if (next.has(current.node.id)) next.delete(current.node.id);
              else next.add(current.node.id);
              return next;
            });
          }
          break;
        case "a":
        case "A":
          if (e.metaKey || e.ctrlKey) {
            e.preventDefault();
            setSelected(() => new Set(visible.map((v) => v.node.id)));
          }
          break;
        default:
          break;
      }
    },
    [
      visible,
      focusedId,
      expanded,
      nodes,
      toggleExpand,
      setSelected,
      onOpen,
      rowVirtualizer,
    ],
  );

  const dragSourceRef = useRef<TreeNodeId | null>(null);
  const [dropTargetId, setDropTargetId] = useState<TreeNodeId | null>(null);

  const handleDragStart = useCallback(
    (node: TreeNode, e: React.DragEvent) => {
      dragSourceRef.current = node.id;

      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", node.id);
      }
    },
    [],
  );

  const handleDragOver = useCallback(
    (node: TreeNode, e: React.DragEvent) => {
      const sourceId = dragSourceRef.current;
      if (!sourceId) return;
      if (canDrop(nodes, sourceId, node.id)) {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
        setDropTargetId(node.id);
      }
    },
    [nodes],
  );

  const handleDragLeave = useCallback((node: TreeNode) => {
    setDropTargetId((prev) => (prev === node.id ? null : prev));
  }, []);

  const handleDrop = useCallback(
    (node: TreeNode, e: React.DragEvent) => {
      e.preventDefault();
      const sourceId = dragSourceRef.current;
      dragSourceRef.current = null;
      setDropTargetId(null);
      if (!sourceId) return;
      if (!canDrop(nodes, sourceId, node.id)) return;
      const source = findSource(nodes, sourceId);
      if (source) onMove?.(source, node);
    },
    [nodes, onMove],
  );

  const handleContextMenu = useCallback(
    (node: TreeNode) => {
      if (!selected.has(node.id)) {
        setSelected(() => new Set([node.id]));
      }
      setFocusedId(node.id);
    },
    [selected, setSelected],
  );

  if (visible.length === 0) {
    if (loading) {
      return (
        <div className={styles.empty + (className ? " " + className : "")} aria-busy="true">
          <Skeleton count={6} width="100%" height={18} borderRadius={4} />
        </div>
      );
    }
    return (
      <div className={styles.empty + (className ? " " + className : "")}>
        {emptyLabel}
      </div>
    );
  }

  return (
    <div
      className={styles.root + (className ? " " + className : "")}
      style={{ height }}
      data-testid="file-tree"
    >
      <div
        ref={scrollRef}
        className={styles.scroll}
        onKeyDown={handleKeyDown}
        tabIndex={0}
        role="tree"
        aria-activedescendant={focusedId ? rowDomId(focusedId) : undefined}
        aria-label={localize("filesTree.ariaLabel", "File tree")}
      >
        <div className={styles.spacer} style={{ height: totalHeight }}>
          {virtualRows.map((vi) => {
            const entry = visible[vi.index];
            if (!entry) return null;
            const { node, depth } = entry;
            const rowNode = (
              <FileTreeRow
                node={node}
                depth={depth}
                expanded={node.kind === "dir" && expanded.has(node.id)}
                selected={selected.has(node.id)}
                focused={focusedId === node.id}
                dropTarget={dropTargetId === node.id}
                draggable={dragEnabled}
                domId={rowDomId(node.id)}
                onClick={handleRowClick}
                onDoubleClick={handleDoubleClick}
                onChevronClick={handleChevronClick}
                onDragStart={handleDragStart}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onContextMenu={renderContextMenu ? () => handleContextMenu(node) : () => undefined}
                badge={renderBadge?.(node)}
              />
            );
            const menuItems = renderContextMenu ? renderContextMenu(node) : [];
            return (
              <div
                key={vi.key}
                className={styles.rowSlot}
                style={{ top: vi.start }}
              >
                {renderContextMenu && menuItems.length > 0 ? (
                  <ContextMenu.Root onOpenChange={(open) => { if (open) handleContextMenu(node); }}>
                    <ContextMenu.Trigger asChild>{rowNode}</ContextMenu.Trigger>
                    <ContextMenu.Portal>
                      <ContextMenu.Content
                        className="app-dropdown global-context-menu"
                        aria-label={localize("filesTree.actionsAriaLabel", "File actions")}
                      >
                        {menuItems.map((item, idx) => (
                          <Fragment key={idx}>
                            {item.separatorBefore ? (
                              <ContextMenu.Separator className="app-dropdown__divider" />
                            ) : null}
                            <ContextMenu.Item
                              className={
                                "app-dropdown__item" +
                                (item.danger ? " " + styles.menuItemDanger : "")
                              }
                              disabled={item.disabled}
                              onSelect={() => item.onSelect()}
                            >
                              <span className="app-dropdown__item-label">{item.label}</span>
                            </ContextMenu.Item>
                          </Fragment>
                        ))}
                      </ContextMenu.Content>
                    </ContextMenu.Portal>
                  </ContextMenu.Root>
                ) : (
                  rowNode
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function findSource(nodes: TreeNode[], id: TreeNodeId): TreeNode | null {
  for (const n of nodes) {
    if (n.id === id) return n;
    if (n.children?.length) {
      const hit = findSource(n.children, id);
      if (hit) return hit;
    }
  }
  return null;
}

export { moveNode };

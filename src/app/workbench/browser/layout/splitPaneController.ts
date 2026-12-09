/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { create } from "zustand";

export const MAX_SPLIT_PANES = 4;
export const MIN_PANE_WIDTH_PX = 320;
export const MIN_PANE_HEIGHT_PX = 220;

export type SplitDirection = "horizontal" | "vertical";

export interface SplitLeafNode {
  kind: "leaf";
  paneId: string;
  sessionId: string | null;
  draftKey: string;
}

export interface SplitGroupNode {
  kind: "group";
  id: string;
  direction: SplitDirection;
  children: SplitNode[];
}

export type SplitNode = SplitLeafNode | SplitGroupNode;

let nextPaneSeq = 2;
let nextGroupSeq = 1;

function makePaneId(): string {
  return `pane-${nextPaneSeq++}`;
}

function makeGroupId(): string {
  return `group-${nextGroupSeq++}`;
}

export function countSplitPanes(node: SplitNode): number {
  if (node.kind === "leaf") return 1;
  return node.children.reduce((sum, child) => sum + countSplitPanes(child), 0);
}

export function listSplitPanes(node: SplitNode): SplitLeafNode[] {
  if (node.kind === "leaf") return [node];
  return node.children.flatMap((child) => listSplitPanes(child));
}

export function findPaneById(node: SplitNode, paneId: string): SplitLeafNode | undefined {
  if (node.kind === "leaf") return node.paneId === paneId ? node : undefined;
  for (const child of node.children) {
    const found = findPaneById(child, paneId);
    if (found) return found;
  }
  return undefined;
}

export function findPaneBySessionId(node: SplitNode, sessionId: string): SplitLeafNode | undefined {
  if (node.kind === "leaf") return node.sessionId === sessionId ? node : undefined;
  for (const child of node.children) {
    const found = findPaneBySessionId(child, sessionId);
    if (found) return found;
  }
  return undefined;
}

export function getSubtreeMinSize(node: SplitNode, axis: SplitDirection): number {
  const leafMin = axis === "horizontal" ? MIN_PANE_WIDTH_PX : MIN_PANE_HEIGHT_PX;
  if (node.kind === "leaf") return leafMin;
  if (node.direction === axis) {
    return node.children.reduce((sum, child) => sum + getSubtreeMinSize(child, axis), 0);
  }
  return node.children.reduce((max, child) => Math.max(max, getSubtreeMinSize(child, axis)), leafMin);
}

export function getTreeStructureSignature(node: SplitNode): string {
  if (node.kind === "leaf") return `L:${node.paneId}`;
  return `G:${node.id}:${node.direction}[${node.children.map(getTreeStructureSignature).join(",")}]`;
}

export function splitPaneNode(
  node: SplitNode,
  targetPaneId: string,
  direction: SplitDirection,
  newLeaf: SplitLeafNode,
  groupId: string,
): { node: SplitNode; inserted: boolean } {
  if (node.kind === "leaf") {
    if (node.paneId !== targetPaneId) return { node, inserted: false };
    return {
      inserted: true,
      node: {
        kind: "group",
        id: groupId,
        direction,
        children: [node, newLeaf],
      },
    };
  }

  for (let i = 0; i < node.children.length; i++) {
    const child = node.children[i];
    if (!child) continue;
    if (child.kind === "leaf" && child.paneId === targetPaneId && node.direction === direction) {
      const nextChildren = node.children.slice();
      nextChildren.splice(i + 1, 0, newLeaf);
      return {
        inserted: true,
        node: { ...node, children: nextChildren },
      };
    }
    const res = splitPaneNode(child, targetPaneId, direction, newLeaf, groupId);
    if (res.inserted) {
      const nextChildren = node.children.slice();
      nextChildren[i] = res.node;
      return {
        inserted: true,
        node: { ...node, children: nextChildren },
      };
    }
  }
  return { node, inserted: false };
}

export function closePaneNode(
  node: SplitNode,
  targetPaneId: string,
): { node: SplitNode | null; removed: boolean } {
  if (node.kind === "leaf") {
    return node.paneId === targetPaneId
      ? { node: null, removed: true }
      : { node, removed: false };
  }

  for (let i = 0; i < node.children.length; i++) {
    const child = node.children[i];
    if (!child) continue;
    const res = closePaneNode(child, targetPaneId);
    if (!res.removed) continue;
    const nextChildren = node.children.slice();
    if (!res.node) {
      nextChildren.splice(i, 1);
    } else {
      nextChildren[i] = res.node;
    }
    if (nextChildren.length === 0) return { node: null, removed: true };
    const singleChild = nextChildren[0];
    if (nextChildren.length === 1 && singleChild) return { node: singleChild, removed: true };
    return { node: { ...node, children: nextChildren }, removed: true };
  }
  return { node, removed: false };
}

export function setPaneSessionNode(
  node: SplitNode,
  paneId: string,
  sessionId: string | null,
): SplitNode {
  if (node.kind === "leaf") {
    if (node.paneId !== paneId || node.sessionId === sessionId) return node;
    return { ...node, sessionId };
  }
  let changed = false;
  const nextChildren = node.children.map((child) => {
    const next = setPaneSessionNode(child, paneId, sessionId);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...node, children: nextChildren } : node;
}

export function migratePaneSessionNode(
  node: SplitNode,
  oldId: string,
  newId: string,
): SplitNode {
  if (node.kind === "leaf") {
    return node.sessionId === oldId ? { ...node, sessionId: newId } : node;
  }
  let changed = false;
  const nextChildren = node.children.map((child) => {
    const next = migratePaneSessionNode(child, oldId, newId);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...node, children: nextChildren } : node;
}

export interface SplitPaneState {
  root: SplitNode;
  activePaneId: string;
  maximizedPaneId: string | null;
  splitPane: (paneId: string, direction: SplitDirection) => { ok: boolean; newPaneId?: string };
  closePane: (paneId: string) => { closed: boolean; nextActivePaneId: string; nextSessionId: string | null };
  focusPane: (paneId: string) => void;
  setPaneSession: (paneId: string, sessionId: string | null) => void;
  setActivePaneSession: (sessionId: string | null) => void;
  migratePaneSession: (oldId: string, newId: string) => void;
  toggleMaximizePane: (paneId: string) => void;
  syncExternalSession: (sessionId: string | null) => void;
  resetSinglePane: (sessionId?: string | null) => void;
}

const INITIAL_PANE_ID = "pane-1";

export const useSplitPaneStore = create<SplitPaneState>((set, get) => ({
  root: { kind: "leaf", paneId: INITIAL_PANE_ID, sessionId: null, draftKey: "home" },
  activePaneId: INITIAL_PANE_ID,
  maximizedPaneId: null,

  splitPane: (paneId, direction) => {
    const state = get();
    if (countSplitPanes(state.root) >= MAX_SPLIT_PANES) {
      return { ok: false };
    }
    const newPaneId = makePaneId();
    const newLeaf: SplitLeafNode = {
      kind: "leaf",
      paneId: newPaneId,
      sessionId: null,
      draftKey: `home:${newPaneId}`,
    };
    const res = splitPaneNode(state.root, paneId, direction, newLeaf, makeGroupId());
    if (!res.inserted) return { ok: false };
    set({
      root: res.node,
      activePaneId: newPaneId,
      maximizedPaneId: null,
    });
    return { ok: true, newPaneId };
  },

  closePane: (paneId) => {
    const state = get();
    const panes = listSplitPanes(state.root);
    if (panes.length <= 1) {
      const only = panes[0];
      return {
        closed: false,
        nextActivePaneId: only?.paneId ?? state.activePaneId,
        nextSessionId: only?.sessionId ?? null,
      };
    }
    const closingIdx = panes.findIndex((p) => p.paneId === paneId);
    const res = closePaneNode(state.root, paneId);
    if (!res.removed || !res.node) {
      return {
        closed: false,
        nextActivePaneId: state.activePaneId,
        nextSessionId: findPaneById(state.root, state.activePaneId)?.sessionId ?? null,
      };
    }
    const remaining = listSplitPanes(res.node);
    const stillActive = remaining.find((p) => p.paneId === state.activePaneId);
    const fallback = remaining[Math.max(0, Math.min(closingIdx, remaining.length - 1))] ?? remaining[0];
    if (!fallback) {
      return {
        closed: false,
        nextActivePaneId: state.activePaneId,
        nextSessionId: null,
      };
    }
    const nextActive = state.activePaneId === paneId || !stillActive ? fallback : stillActive;
    const nextMax =
      state.maximizedPaneId === paneId || remaining.length <= 1 ? null : state.maximizedPaneId;
    set({
      root: res.node,
      activePaneId: nextActive.paneId,
      maximizedPaneId: nextMax,
    });
    return {
      closed: true,
      nextActivePaneId: nextActive.paneId,
      nextSessionId: nextActive.sessionId,
    };
  },

  focusPane: (paneId) => {
    set((s) => (s.activePaneId === paneId ? s : { activePaneId: paneId }));
  },

  setPaneSession: (paneId, sessionId) => {
    set((s) => ({ root: setPaneSessionNode(s.root, paneId, sessionId) }));
  },

  setActivePaneSession: (sessionId) => {
    set((s) => ({ root: setPaneSessionNode(s.root, s.activePaneId, sessionId) }));
  },

  migratePaneSession: (oldId, newId) => {
    if (oldId === newId) return;
    set((s) => ({ root: migratePaneSessionNode(s.root, oldId, newId) }));
  },

  toggleMaximizePane: (paneId) => {
    set((s) => ({
      maximizedPaneId: s.maximizedPaneId === paneId ? null : paneId,
      activePaneId: paneId,
    }));
  },

  syncExternalSession: (sessionId) => {
    set((s) => {
      if (sessionId) {
        const existing = findPaneBySessionId(s.root, sessionId);
        if (existing) {
          return s.activePaneId === existing.paneId ? s : { activePaneId: existing.paneId };
        }
      }
      return { root: setPaneSessionNode(s.root, s.activePaneId, sessionId) };
    });
  },

  resetSinglePane: (sessionId = null) => {
    set({
      root: { kind: "leaf", paneId: INITIAL_PANE_ID, sessionId, draftKey: "home" },
      activePaneId: INITIAL_PANE_ID,
      maximizedPaneId: null,
    });
  },
}));

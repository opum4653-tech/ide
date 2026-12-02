/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { create } from "zustand";

export type CanvasTabKind = "markdown" | "html" | "react" | "svg" | "code" | "image" | "pdf";

export interface CanvasTab {
   
  canvasId: string;
  kind: CanvasTabKind;
  title: string;
   
  content?: string;
   
  sourcePath?: string;
   
  documentRef?: string;
}

export const CANVAS_DEFAULT_WIDTH = 620;
export const CANVAS_MIN_WIDTH = 360;
 
export const CANVAS_MAX_VIEWPORT_RATIO = 0.72;
export const CANVAS_WIDTH_KEY = "canvas-panel-width";

interface CanvasState {
  tabs: CanvasTab[];
  activeCanvasId: string | null;
  open: boolean;
   
  width: number;
   
  openTab(tab: CanvasTab): void;
   
  setActive(canvasId: string): void;
   
  updateContent(canvasId: string, content: string): void;
  renameTab(canvasId: string, title: string): void;
  closeTab(canvasId: string): void;
  close(): void;
  setWidth(width: number): void;
   
  reset(): void;
}

function readStoredWidth(): number {
  if (typeof window === "undefined") return CANVAS_DEFAULT_WIDTH;
  try {
    const raw = window.localStorage.getItem(CANVAS_WIDTH_KEY);
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : CANVAS_DEFAULT_WIDTH;
  } catch {
    return CANVAS_DEFAULT_WIDTH;
  }
}

export function clampCanvasWidth(
  desiredWidth: number,
  containerWidth: number,
): number {
  const base = Number.isFinite(desiredWidth) && desiredWidth > 0 ? desiredWidth : CANVAS_DEFAULT_WIDTH;
  const container = Number.isFinite(containerWidth) && containerWidth > 0 ? containerWidth : 0;
  const caps = [CANVAS_MAX_VIEWPORT_RATIO * (container || 1280)];
  if (container > 0) caps.push(container - 320);
  const max = Math.max(CANVAS_MIN_WIDTH, Math.min(...caps));
  return Math.min(Math.max(base, CANVAS_MIN_WIDTH), max);
}

export const useCanvasStore = create<CanvasState>((set) => ({
  tabs: [],
  activeCanvasId: null,
  open: false,
  width: readStoredWidth(),

  openTab: (tab) =>
    set((state) => {
      const exists = state.tabs.some((t) => t.canvasId === tab.canvasId);
      const tabs = exists
        ? state.tabs.map((t) => (t.canvasId === tab.canvasId ? { ...t, ...tab } : t))
        : [...state.tabs, tab];
      return { tabs, activeCanvasId: tab.canvasId, open: true };
    }),

  setActive: (canvasId) =>
    set((state) =>
      state.tabs.some((t) => t.canvasId === canvasId)
        ? { activeCanvasId: canvasId, open: true }
        : state,
    ),

  updateContent: (canvasId, content) =>
    set((state) => ({
      tabs: state.tabs.map((t) => (t.canvasId === canvasId ? { ...t, content } : t)),
    })),

  renameTab: (canvasId, title) =>
    set((state) => ({
      tabs: state.tabs.map((t) => (t.canvasId === canvasId ? { ...t, title } : t)),
    })),

  closeTab: (canvasId) =>
    set((state) => {
      const index = state.tabs.findIndex((t) => t.canvasId === canvasId);
      if (index < 0) return state;
      const tabs = state.tabs.filter((t) => t.canvasId !== canvasId);
      if (tabs.length === 0) return { tabs, activeCanvasId: null, open: false };
      const nextActive =
        state.activeCanvasId === canvasId
          ? (tabs[Math.min(index, tabs.length - 1)]?.canvasId ?? null)
          : state.activeCanvasId;
      return { tabs, activeCanvasId: nextActive };
    }),

  close: () => set({ open: false }),

  setWidth: (width) => {
    try {
      window.localStorage.setItem(CANVAS_WIDTH_KEY, String(width));
    } catch {
       
    }
    set({ width });
  },

  reset: () => set({ tabs: [], activeCanvasId: null, open: false }),
}));

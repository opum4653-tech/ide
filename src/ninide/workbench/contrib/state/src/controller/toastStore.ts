/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { create } from "zustand";

const MAX_QUEUE = 8;

const PERSISTENT_TOAST_PREFIX = "p:";
function clampTtlMs(id: string, ttlMs: number): number {
  if (ttlMs === 0 && !id.startsWith(PERSISTENT_TOAST_PREFIX)) {
    if (typeof import.meta !== "undefined" && (import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV) {
      console.warn(`[toast-store] ttlMs:0 requires id with "p:" prefix; got "${id}". Falling back to ${DEFAULT_TTL_MS}ms.`);
    }
    return DEFAULT_TTL_MS;
  }
  return ttlMs;
}
const DEFAULT_TTL_MS = 5000;

const TEXT_DEDUPE_WINDOW_MS = 3000;

export type ToastKind = "info" | "warning" | "error";

export interface ToastAction {
  label: string;
   
  onClick: () => void;
   
  hint?: string;
}

export interface ToastEntry {
   
  id: string;
  message: string;
  kind: ToastKind;
  createdAt: number;
   
  ttlMs: number;
   
  action?: ToastAction;
}

interface ToastState {
  queue: ToastEntry[];
  push: (entry: Omit<ToastEntry, "createdAt"> & { ttlMs?: number }) => string;
  dismiss: (id: string) => void;
  clear: () => void;
}

let toastCounter = 0;
const newToastId = (): string => `t-${Date.now()}-${++toastCounter}`;

export function setToast(
  message: string,
  opts: { kind?: ToastKind; id?: string; ttlMs?: number; action?: ToastAction } = {},
): string {
  return useToastStore.getState().push({
    id: opts.id ?? newToastId(),
    message,
    kind: opts.kind ?? "info",
    ttlMs: opts.ttlMs ?? DEFAULT_TTL_MS,
    action: opts.action,
  });
}

export const useToastStore = create<ToastState>((set) => ({
  queue: [],
  push: (entry) => {
    const id = entry.id;
    const createdAt = Date.now();
    const rawTtlMs = entry.ttlMs ?? DEFAULT_TTL_MS;
    const ttlMs = clampTtlMs(id, rawTtlMs);
    let resultId = id;
    set((s) => {
       
      const existing = s.queue.find((t) => t.id === id);
      if (existing) {
        return {
          queue: s.queue.map((t) =>
            t.id === id ? { ...t, message: entry.message, kind: entry.kind, createdAt, ttlMs, action: entry.action } : t,
          ),
        };
      }
       
      const dup = s.queue.find(
        (t) => t.message === entry.message && createdAt - t.createdAt < TEXT_DEDUPE_WINDOW_MS,
      );
      if (dup) {
        resultId = dup.id;
        return {
          queue: s.queue.map((t) =>
            t.id === dup.id ? { ...t, kind: entry.kind, createdAt, ttlMs, action: entry.action } : t,
          ),
        };
      }
      const next = [...s.queue, { id, message: entry.message, kind: entry.kind, createdAt, ttlMs, action: entry.action }];

      while (next.length > MAX_QUEUE) {
        const evictIdx = next.findIndex((t) => !t.id.startsWith(PERSISTENT_TOAST_PREFIX));
        if (evictIdx === -1) break;  
        next.splice(evictIdx, 1);
      }
      return { queue: next };
    });
    return resultId;
  },
  dismiss: (id) =>
    set((s) => ({ queue: s.queue.filter((t) => t.id !== id) })),
  clear: () => set({ queue: [] }),
}));

export const selectToasts = (s: ToastState): ToastEntry[] => s.queue;

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { create } from "zustand";

interface AbortState {
  controllers: Record<string, AbortController>;
  register: (sessionId: string) => AbortController;
  abort: (sessionId: string) => void;
  clear: (sessionId: string) => void;
}

export const useAbortStore = create<AbortState>((set, get) => ({
  controllers: {},
  register: (sessionId) => {

    const existing = get().controllers[sessionId];
    if (existing && !existing.signal.aborted) existing.abort();
    const controller = new AbortController();
    set((s) => ({ controllers: { ...s.controllers, [sessionId]: controller } }));
    return controller;
  },
  abort: (sessionId) => {
    const c = get().controllers[sessionId];
    if (!c) return;
    if (!c.signal.aborted) c.abort();
    set((s) => {
      const next = { ...s.controllers };
      delete next[sessionId];
      return { controllers: next };
    });
  },
  clear: (sessionId) => {
    set((s) => {
      if (!(sessionId in s.controllers)) return s;
      const next = { ...s.controllers };
      delete next[sessionId];
      return { controllers: next };
    });
  },
}));

export function selectAbortSignal(sessionId: string): AbortSignal | undefined {
  return useAbortStore.getState().controllers[sessionId]?.signal;
}

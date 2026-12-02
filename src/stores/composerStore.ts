/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { create } from "zustand";

export interface ComposerInitial {
  subject?: string;
  body?: string;
  threadId?: string;
  draftId?: string;
  to?: string;
  cc?: string;
  bcc?: string;
}

export interface ComposerStoreState {
  open: boolean;
  initial: ComposerInitial | null;
  openComposer: (initial?: ComposerInitial) => void;
  closeComposer: () => void;
}

export const useComposerStore = create<ComposerStoreState>((set) => ({
  open: false,
  initial: null,
  openComposer: (initial) => set({ open: true, initial: initial ?? null }),
  closeComposer: () => set({ open: false, initial: null }),
}));

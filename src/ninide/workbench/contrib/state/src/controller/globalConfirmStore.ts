/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { create } from "zustand";

export type ConfirmTone = "info" | "warning" | "danger" | "neutral";

export interface ConfirmRequest {
   
  id: string;
   
  title: string;
   
  description?: string;
   
  tone?: ConfirmTone;
   
  confirmLabel?: string;
   
  cancelLabel?: string;
   
  resolve: (value: boolean) => void;
}

interface ConfirmStoreState {
  pending: ConfirmRequest | null;
  show: (request: Omit<ConfirmRequest, "resolve" | "id"> & { id?: string }) => Promise<boolean>;
  resolve: (id: string, value: boolean) => void;
  dismiss: () => void;
}

const FALLBACK_TITLE = "Confirm";

let requestCounter = 0;
const mintId = (): string => `confirm-${Date.now().toString(36)}-${(requestCounter += 1).toString(36)}`;

export const useGlobalConfirmStore = create<ConfirmStoreState>((set, get) => ({
  pending: null,
  show: ({ title, description, tone, confirmLabel, cancelLabel, id }) =>
    new Promise<boolean>((resolve) => {
      const requestId = id ?? mintId();

      const previous = get().pending;
      if (previous && previous.id !== requestId) previous.resolve(false);
      set({
        pending: {
          id: requestId,
          title: title.trim() || FALLBACK_TITLE,
          ...(description === undefined ? {} : { description }),
          ...(tone === undefined ? {} : { tone }),
          ...(confirmLabel === undefined ? {} : { confirmLabel }),
          ...(cancelLabel === undefined ? {} : { cancelLabel }),
          resolve,
        },
      });
    }),
  resolve: (id, value) => {
    const pending = get().pending;
    if (!pending || pending.id !== id) return;
    pending.resolve(value);
    set({ pending: null });
  },
  dismiss: () => {
    const pending = get().pending;
    if (!pending) return;
    pending.resolve(false);
    set({ pending: null });
  },
}));

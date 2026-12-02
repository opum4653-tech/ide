/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { create } from "zustand";

export interface PendingExpert {
   
  name: string;
   
  prompt: string;
   
  description: string;
   
  quickPrompt?: string;
   
  expertId: string;
   
  source: string;
   
  avatarLocal?: string;
}

interface PendingExpertState {
   
  expert: PendingExpert | null;
   
  set: (expert: PendingExpert) => void;
   
  clear: () => void;
}

export const usePendingExpertStore = create<PendingExpertState>((set) => ({
  expert: null,
  set: (expert) => set({ expert }),
  clear: () => set({ expert: null }),
}));

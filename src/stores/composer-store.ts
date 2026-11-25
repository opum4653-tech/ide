 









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

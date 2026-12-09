/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { create } from "zustand";

export type AnnouncementIconKind =
  | "sparkles"
  | "infinity"
  | "play"
  | "shield"
  | "zap"
  | "globe";

export interface ServerAnnouncementItem {
  icon?: AnnouncementIconKind;
  title: string;
  description: string;
}

export interface ServerAnnouncementAction {
  label: string;
  url?: string;
}

export interface ServerAnnouncement {
  id: string;
  eyebrow?: string;
  title: string;
  imageUrl?: string;
  items: ServerAnnouncementItem[];
  secondaryAction?: ServerAnnouncementAction;
  primaryAction?: ServerAnnouncementAction;
}

const DISMISSED_PREFIX = "app.dismissed.announcement.";

function isAnnouncementDismissed(id: string): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(`${DISMISSED_PREFIX}${id}`) === "1";
  } catch {
    return false;
  }
}

function markAnnouncementDismissed(id: string): void {
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(`${DISMISSED_PREFIX}${id}`, "1");
    }
  } catch {
    // ignore storage failures
  }
}

interface AnnouncementState {
  active: ServerAnnouncement | null;
  setAnnouncement: (announcement: ServerAnnouncement | null) => void;
  dismissAnnouncement: () => void;
}

export const useAnnouncementStore = create<AnnouncementState>((set, get) => ({
  active: null,
  setAnnouncement: (announcement) => {
    if (!announcement) {
      set({ active: null });
      return;
    }
    if (isAnnouncementDismissed(announcement.id)) return;
    set({ active: announcement });
  },
  dismissAnnouncement: () => {
    const current = get().active;
    if (current) {
      markAnnouncementDismissed(current.id);
    }
    set({ active: null });
  },
}));

export function setServerAnnouncement(announcement: ServerAnnouncement | null): void {
  useAnnouncementStore.getState().setAnnouncement(announcement);
}

export function dismissServerAnnouncement(): void {
  useAnnouncementStore.getState().dismissAnnouncement();
}

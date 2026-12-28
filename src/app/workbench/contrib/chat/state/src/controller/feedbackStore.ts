/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { create } from "zustand";
import debounce from "lodash/debounce";

export type FeedbackRating = "up" | "down";

export interface FeedbackEntry {
  rating: FeedbackRating;
   
  stars?: number;
   
  note?: string;
  ts: number;
}

export type FeedbackMap = Record<string, FeedbackEntry>;

const STORAGE_KEY = "app.feedback";

function keyOf(sessionId: string, messageId: string): string {
  return `${sessionId}:${messageId}`;
}

function clampStars(stars: number | undefined): number | undefined {
  if (stars == null) return undefined;
  if (!Number.isFinite(stars)) return undefined;
  return Math.max(1, Math.min(5, Math.round(stars)));
}

function load(): FeedbackMap {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const obj = JSON.parse(raw);
    return obj && typeof obj === "object" ? (obj as FeedbackMap) : {};
  } catch {
    return {};
  }
}

const save = debounce((map: FeedbackMap) => {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
     
  }
}, 250);

interface FeedbackState {
   
  entries: FeedbackMap;
   
  setRating: (sessionId: string, messageId: string, rating: FeedbackRating) => void;
   
  setDetailed: (
    sessionId: string,
    messageId: string,
    data: { rating: FeedbackRating; stars?: number; note?: string },
  ) => void;
   
  clearRating: (sessionId: string, messageId: string) => void;

  renameSession: (oldId: string, newId: string) => void;
   
  getRating: (sessionId: string, messageId: string) => FeedbackEntry | null;
   
  __replace: (map: FeedbackMap) => void;
}

export const useFeedbackStore = create<FeedbackState>((set, get) => ({
  entries: load(),
  setRating: (sessionId, messageId, rating) =>
    set((s) => {
      const k = keyOf(sessionId, messageId);
      const prev = s.entries[k];
       
      if (prev && prev.rating === rating) {
        const next = { ...s.entries };
        delete next[k];
        save(next);
        return { entries: next };
      }
      const next: FeedbackMap = {
        ...s.entries,
        [k]: { rating, ts: Date.now() },
      };
      save(next);
      return { entries: next };
    }),
  setDetailed: (sessionId, messageId, data) =>
    set((s) => {
      const k = keyOf(sessionId, messageId);
      const next: FeedbackMap = {
        ...s.entries,
        [k]: {
          rating: data.rating,
          stars: clampStars(data.stars),
          note: data.note?.trim() || undefined,
          ts: Date.now(),
        },
      };
      save(next);
      return { entries: next };
    }),
  clearRating: (sessionId, messageId) =>
    set((s) => {
      const k = keyOf(sessionId, messageId);
      if (!(k in s.entries)) return s;
      const next = { ...s.entries };
      delete next[k];
      save(next);
      return { entries: next };
    }),
  renameSession: (oldId, newId) =>
    set((s) => {
      if (oldId === newId) return s;
      const prefix = `${oldId}:`;
      let changed = false;
      const next: FeedbackMap = {};
      for (const [k, v] of Object.entries(s.entries)) {
        if (k.startsWith(prefix)) {

          const messageId = k.slice(prefix.length);
          next[`${newId}:${messageId}`] = v;
          changed = true;
        } else {
          next[k] = v;
        }
      }
      if (!changed) return s;
      save(next);
      return { entries: next };
    }),
  getRating: (sessionId, messageId) => {
    return get().entries[keyOf(sessionId, messageId)] ?? null;
  },
  __replace: (map) => {
    save(map);
    set({ entries: map });
  },
}));

export function normalizeStars(stars: number | undefined): number | undefined {
  return clampStars(stars);
}

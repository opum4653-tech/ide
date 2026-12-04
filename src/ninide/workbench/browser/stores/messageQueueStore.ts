/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { create } from "zustand";
import {
  rendererStorageList,
  rendererStorageRead,
  rendererStorageRemove,
  rendererStorageWrite,
} from "@ninide/ui-contract/pi-client";

import type { UserContentPart } from "@ninide/ui-state/session-store";

export interface QueueItem {
   
  id: string;
   
  text: string;

  content?: UserContentPart[];
   
  paused: boolean;
   
  createdAt: number;
}

type QueueMap = Record<string, QueueItem[]>;

interface QueueState {
  queues: QueueMap;
   
  enqueue: (sessionId: string, text: string, content?: UserContentPart[]) => string;
   
  update: (sessionId: string, id: string, text: string) => void;
   
  remove: (sessionId: string, id: string) => void;
   
  reorder: (sessionId: string, from: number, to: number) => void;
   
  setPaused: (sessionId: string, id: string, paused: boolean) => void;
   
  shiftNext: (sessionId: string) => QueueItem | null;
   
  clear: (sessionId: string) => void;
   
  getQueue: (sessionId: string) => QueueItem[];
}

const newId = () =>
  `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

function queueOf(map: QueueMap, sessionId: string): QueueItem[] {
  return map[sessionId] ?? [];
}

export const MESSAGE_QUEUE_NAMESPACE = "message-queue.v1";
const queueKey = (sessionId: string) => sessionId;

function persistQueue(sessionId: string, queue: QueueItem[]): void {
  if (queue.length === 0) {
    void rendererStorageRemove(MESSAGE_QUEUE_NAMESPACE, queueKey(sessionId)).catch(() => undefined);
    return;
  }
  void rendererStorageWrite(MESSAGE_QUEUE_NAMESPACE, queueKey(sessionId), queue).catch(
    () => undefined,
  );
}

export const useMessageQueueStore = create<QueueState>((set, get) => ({
  queues: {},
  enqueue: (sessionId, text, content) => {
    const id = newId();
    const item: QueueItem = { id, text, ...(content && content.length > 0 ? { content } : {}), paused: false, createdAt: Date.now() };
    set((s) => {
      const next = [...queueOf(s.queues, sessionId), item];
      persistQueue(sessionId, next);
      return { queues: { ...s.queues, [sessionId]: next } };
    });
    return id;
  },
  update: (sessionId, id, text) =>
    set((s) => {
      const q = queueOf(s.queues, sessionId);
      if (!q.some((it) => it.id === id)) return s;
      const next = q.map((it) => (it.id === id ? { ...it, text } : it));
      persistQueue(sessionId, next);
      return { queues: { ...s.queues, [sessionId]: next } };
    }),
  remove: (sessionId, id) =>
    set((s) => {
      const q = queueOf(s.queues, sessionId);
      if (!q.some((it) => it.id === id)) return s;
      const next = q.filter((it) => it.id !== id);
      const queues = { ...s.queues };
      if (next.length === 0) delete queues[sessionId];
      else queues[sessionId] = next;
      persistQueue(sessionId, next);
      return { queues };
    }),
  reorder: (sessionId, from, to) =>
    set((s) => {
      const q = queueOf(s.queues, sessionId);
      if (from < 0 || from >= q.length || q.length === 0) return s;
      const clampedTo = Math.max(0, Math.min(to, q.length - 1));
      if (from === clampedTo) return s;
      const next = [...q];
      const [moved] = next.splice(from, 1);
      next.splice(clampedTo, 0, moved);
      persistQueue(sessionId, next);
      return { queues: { ...s.queues, [sessionId]: next } };
    }),
  setPaused: (sessionId, id, paused) =>
    set((s) => {
      const q = queueOf(s.queues, sessionId);
      if (!q.some((it) => it.id === id)) return s;
      const next = q.map((it) => (it.id === id ? { ...it, paused } : it));
      persistQueue(sessionId, next);
      return { queues: { ...s.queues, [sessionId]: next } };
    }),
  shiftNext: (sessionId) => {
    const q = queueOf(get().queues, sessionId);
    const idx = q.findIndex((it) => !it.paused);
    if (idx === -1) return null;

    const next = [...q];
    const [item] = next.splice(idx, 1);
    const queues = { ...get().queues };
    if (next.length === 0) delete queues[sessionId];
    else queues[sessionId] = next;
    persistQueue(sessionId, next);
    set({ queues });
    return item;
  },
  clear: (sessionId) =>
    set((s) => {
      if (!(sessionId in s.queues)) return s;
      const queues = { ...s.queues };
      delete queues[sessionId];
      persistQueue(sessionId, []);
      return { queues };
    }),
  getQueue: (sessionId) => queueOf(get().queues, sessionId),
}));

export async function hydrateMessageQueue(): Promise<number> {
  const res = await rendererStorageList<QueueItem[]>(MESSAGE_QUEUE_NAMESPACE);
  if (!res.ok) return 0;
  const incoming: QueueMap = {};
  let count = 0;
  for (const entry of res.values) {
    if (Array.isArray(entry.value) && entry.value.length > 0) {
      incoming[entry.key] = entry.value;
      count += 1;
    }
  }
  if (count > 0) {
    queueMicrotask(() => {
      useMessageQueueStore.setState((prev) => ({ queues: { ...prev.queues, ...incoming } }));
    });
  }
  return count;
}

export async function loadPersistedQueue(sessionId: string): Promise<QueueItem[] | null> {
  const res = await rendererStorageRead<QueueItem[]>(
    MESSAGE_QUEUE_NAMESPACE,
    queueKey(sessionId),
  );
  if (!res.ok || !res.value) return null;
  return Array.isArray(res.value) ? res.value : null;
}

export function hasActiveItems(q: QueueItem[]): boolean {
  return q.some((it) => !it.paused);
}

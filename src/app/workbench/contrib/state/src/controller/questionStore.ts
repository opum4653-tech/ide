/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { create } from "zustand";

export interface QuestionOption {
  label: string;
  description?: string;
  recommended?: boolean;
}

export interface QuestionResolutionSummary {
  title: string;
  outcome: "answered" | "dismissed";
  summary?: string;
  timestamp: number;
}

export interface QuestionItem {
  id: string;
  question: string;
  options: Array<string | QuestionOption>;
  multiSelect?: boolean;
}

export interface QuestionRequest {
  requestId: string;
  sessionId: string;
  toolCallId: string;
  title: string;
  questions: QuestionItem[];
  timeout?: number;
  issuedAt?: number;
}

interface QuestionState {
  queues: Record<string, QuestionRequest[]>;
  lastResolution?: Record<string, QuestionResolutionSummary>;
  request: (q: QuestionRequest) => void;
  dismiss: (
    requestId: string,
    sessionId?: string,
    resolution?: Omit<QuestionResolutionSummary, "timestamp">,
  ) => void;
  clearResolution: (sessionId: string) => void;
  prune: () => void;
}

const QUEUE_CAP = Math.max(
  1,
  Number(
    import.meta.env?.VITE_APP_QUESTION_QUEUE_CAP ??
      (typeof window !== "undefined" &&
        (window as { __APP_QUESTION_QUEUE_CAP?: string }).__APP_QUESTION_QUEUE_CAP) ??
      8,
  ),
);
const QUEUE_TTL_MS = Math.max(
  1_000,
  Number(
    import.meta.env?.VITE_APP_QUESTION_TTL_MS ??
      (typeof window !== "undefined" &&
        (window as { __APP_QUESTION_TTL_MS?: string }).__APP_QUESTION_TTL_MS) ??
      5 * 60_000,
  ),
);

function isExpired(_q: QuestionRequest, _now: number): boolean {
  return false;
}

export const useQuestionStore = create<QuestionState>((set) => ({
  queues: {},
  request: (q) =>
    set((s) => {
      const sid = q.sessionId || "__global";
      const prev = s.queues[sid] ?? [];
      const now = Date.now();
      const stamped: QuestionRequest = typeof q.issuedAt === "number" ? q : { ...q, issuedAt: now };
      const fresh = prev.filter((existing) => !isExpired(existing, now));
      const next = [...fresh, stamped];
      const trimmed = next.length > QUEUE_CAP ? next.slice(next.length - QUEUE_CAP) : next;
      return { queues: { ...s.queues, [sid]: trimmed } };
    }),
  dismiss: (requestId, sessionId, resolution) =>
    set((s) => {
      const nextResolution =
        sessionId && resolution
          ? { ...(s.lastResolution ?? {}), [sessionId]: { ...resolution, timestamp: Date.now() } }
          : s.lastResolution;
      if (sessionId) {
        const prev = s.queues[sessionId];
        if (!prev) return nextResolution ? { lastResolution: nextResolution } : s;
        return {
          queues: {
            ...s.queues,
            [sessionId]: prev.filter((q) => q.requestId !== requestId),
          },
          ...(nextResolution ? { lastResolution: nextResolution } : {}),
        };
      }
      const queues = { ...s.queues };
      for (const sid of Object.keys(queues)) {
        queues[sid] = queues[sid].filter((q) => q.requestId !== requestId);
      }
      return { queues, ...(nextResolution ? { lastResolution: nextResolution } : {}) };
    }),
  clearResolution: (sessionId) =>
    set((s) => {
      if (!s.lastResolution || !s.lastResolution[sessionId]) return s;
      const next = { ...s.lastResolution };
      delete next[sessionId];
      return { lastResolution: next };
    }),
  prune: () =>
    set((s) => {
      const now = Date.now();
      const queues: Record<string, QuestionRequest[]> = {};
      for (const [sid, items] of Object.entries(s.queues)) {
        const filtered = items.filter((q) => !isExpired(q, now));
        if (filtered.length > 0) queues[sid] = filtered;
      }
      return { queues };
    }),
}));

export const QUESTION_QUEUE_CAP = QUEUE_CAP;
export const QUESTION_QUEUE_TTL_MS = QUEUE_TTL_MS;

export const selectQuestionForSession =
  (sessionId: string | null) =>
  (s: QuestionState): QuestionRequest | null => {
    if (!sessionId) return null;
    return s.queues[sessionId]?.[0] ?? null;
  };

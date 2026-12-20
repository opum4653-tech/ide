/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { create } from "zustand";

export interface SessionGoalBannerState {
  objective: string;
  status: "active" | "completed" | "paused" | "failed";
  runsUsed?: number;
  maxRuns?: number;
  updatedAt: number;
}

export interface SessionSignalNotice {
  id: string;
  kind: "hook" | "skill" | "nudge";
  title: string;
  detail?: string;
  allowed?: boolean;
  timestamp: number;
}

export interface SessionSecretPrompt {
  requestId: string;
  sessionId: string;
  key: string;
  label: string;
  description?: string;
}

export interface SessionBtwState {
  question: string;
  answer: string;
  loading: boolean;
  error?: string;
}

interface SessionSignalStoreState {
  goals: Record<string, SessionGoalBannerState | undefined>;
  notices: Record<string, SessionSignalNotice[]>;
  secretPrompts: Record<string, SessionSecretPrompt | undefined>;
  btw: Record<string, SessionBtwState | undefined>;
  setGoal: (sessionId: string, goal: SessionGoalBannerState | undefined) => void;
  pushNotice: (sessionId: string, notice: Omit<SessionSignalNotice, "id" | "timestamp">) => void;
  clearNotices: (sessionId: string) => void;
  setSecretPrompt: (sessionId: string, prompt: SessionSecretPrompt | undefined) => void;
  setBtw: (sessionId: string, state: SessionBtwState | undefined) => void;
}

export const useSessionSignalStore = create<SessionSignalStoreState>((set) => ({
  goals: {},
  notices: {},
  secretPrompts: {},
  btw: {},

  setGoal: (sessionId, goal) =>
    set((s) => ({
      goals: { ...s.goals, [sessionId]: goal },
    })),

  pushNotice: (sessionId, notice) =>
    set((s) => {
      const prev = s.notices[sessionId] ?? [];
      const item: SessionSignalNotice = {
        ...notice,
        id: `sig-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: Date.now(),
      };
      const next = [...prev, item].slice(-6);
      return { notices: { ...s.notices, [sessionId]: next } };
    }),

  clearNotices: (sessionId) =>
    set((s) => {
      if (!s.notices[sessionId]?.length) return s;
      const next = { ...s.notices };
      delete next[sessionId];
      return { notices: next };
    }),

  setSecretPrompt: (sessionId, prompt) =>
    set((s) => ({
      secretPrompts: { ...s.secretPrompts, [sessionId]: prompt },
    })),

  setBtw: (sessionId, btwState) =>
    set((s) => ({
      btw: { ...s.btw, [sessionId]: btwState },
    })),
}));

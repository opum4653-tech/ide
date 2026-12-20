/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { create } from "zustand";
import { LRUCache } from "lru-cache";
import type { SubagentLiveEvent } from "@app/shared-types";

export interface SubagentRuntime {
   
  id: string;
   
  childSessionId?: string;
   
  description: string;
   
  subagentType?: string;
   
  status: string;
   
  durationMs?: number;
   
  turnCount?: number;
   
  toolCallCount?: number;
   
  tokensUsed?: number;
   
  contextWindowTokens?: number;
   
  contextUsagePct?: number;
   
  toolsUsed?: string[];
   
  error?: string;
   
  output?: string;
}

interface SubagentState {
   
  bySession: Record<string, Record<string, SubagentRuntime>>;
   
  applyEvent: (e: SubagentLiveEvent) => void;
   
  getForSession: (sessionId: string | null) => SubagentRuntime[];
   
  clearFinished: (sessionId: string) => void;
   
  clearSession: (sessionId: string) => void;
}

const subagentListCache = new LRUCache<
  string,
  { map: Record<string, SubagentRuntime>; list: SubagentRuntime[] }
>({ max: 64 });
const EMPTY_SUBAGENT_LIST: SubagentRuntime[] = [];

export const useSubagentStore = create<SubagentState>((set, get) => ({
  bySession: {},

  applyEvent: (e) =>
    set((s) => {
      const sessionMap = s.bySession[e.sessionId] ?? {};
      const prev = sessionMap[e.subagentId];
      const next: SubagentRuntime = {
        id: e.subagentId,
        childSessionId: e.childSessionId ?? prev?.childSessionId,
        description: e.description ?? prev?.description ?? "",
        subagentType: e.subagentType ?? prev?.subagentType,
        status: e.status ?? prev?.status ?? "running",
        durationMs: e.durationMs ?? prev?.durationMs,
        turnCount: e.turnCount ?? prev?.turnCount,
        toolCallCount: e.toolCallCount ?? prev?.toolCallCount,
        tokensUsed: e.tokensUsed ?? prev?.tokensUsed,
        contextWindowTokens: e.contextWindowTokens ?? prev?.contextWindowTokens,
        contextUsagePct: e.contextUsagePct ?? prev?.contextUsagePct,
        toolsUsed: e.toolsUsed ?? prev?.toolsUsed,
        error: e.error ?? prev?.error,
        output: e.output ?? prev?.output,
      };
      return {
        bySession: {
          ...s.bySession,
          [e.sessionId]: { ...sessionMap, [e.subagentId]: next },
        },
      };
    }),

  getForSession: (sessionId) => {
    if (!sessionId) return EMPTY_SUBAGENT_LIST;
    const state = get();
    const map = state.bySession[sessionId];
    if (!map) return EMPTY_SUBAGENT_LIST;

    const cached = subagentListCache.get(sessionId);
    if (cached && cached.map === map) return cached.list;
    const list = Object.values(map).sort((a, b) => {
      const aRunning = a.status === "running" ? 0 : 1;
      const bRunning = b.status === "running" ? 0 : 1;
      return aRunning - bRunning;
    });
    subagentListCache.set(sessionId, { map, list });
    return list;
  },

  clearFinished: (sessionId) =>
    set((s) => {
      const map = s.bySession[sessionId];
      if (!map) return s;
      const filtered: Record<string, SubagentRuntime> = {};
      for (const [id, rt] of Object.entries(map)) {
        if (rt.status === "running") filtered[id] = rt;
      }
      return { bySession: { ...s.bySession, [sessionId]: filtered } };
    }),

  clearSession: (sessionId) =>
    set((s) => {
      if (!s.bySession[sessionId]) return s;
      const next = { ...s.bySession };
      delete next[sessionId];
      return { bySession: next };
    }),
}));

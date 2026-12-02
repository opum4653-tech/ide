/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { create } from "zustand";
import type { SessionSummary, SessionStatus } from "@ninide/shared-types";
import type { WorkspaceInfo } from "@ninide/ui-contract/pi-client";

export const HOME_DRAFT_KEY = "__home__";
export const ASSISTANT_DRAFT_KEY = "__assistant__";

function isDeletedSession(deletedIds: readonly string[], sessionId: string): boolean {
  return deletedIds.includes(sessionId);
}

function normalizeStorePath(input: string): string {
  const trimmed = (input || "").trim();
  if (!trimmed) return "";
  const slashed = trimmed.replace(/\\/g, "/");
  if (slashed === "/" || /^[a-zA-Z]:\/$/.test(slashed)) return slashed.toLowerCase();
  return slashed.replace(/\/+$/, "").toLowerCase();
}

function findMatchingWorkspaceKey(
  workspaceSessions: Record<string, SessionSummary[]>,
  targetCwd: string,
): string | null {
  if (Object.prototype.hasOwnProperty.call(workspaceSessions, targetCwd)) return targetCwd;
  const norm = normalizeStorePath(targetCwd);
  if (!norm) return null;
  for (const existingKey of Object.keys(workspaceSessions)) {
    if (normalizeStorePath(existingKey) === norm) return existingKey;
  }
  return null;
}

interface SessionsState {
   
  independent: SessionSummary[];
   
  workspaces: WorkspaceInfo[];
   
  workspaceSessions: Record<string, SessionSummary[]>;
   
  tasksOpen: boolean;
   
  spacesOpen: boolean;
   
  expanded: Record<string, boolean>;

  homeCwd: string;
  currentSessionId: string | null;
  loading: boolean;
  error: string | null;
   
  query: string;
   
  filterStatus: SessionStatus | null;
   
  filterDate: string | null;

  showArchived: boolean;

  drafts: Record<string, string>;

  setIndependent: (list: SessionSummary[]) => void;
  setWorkspaces: (list: WorkspaceInfo[]) => void;
  setWorkspaceSessions: (cwd: string, list: SessionSummary[]) => void;
  setTasksOpen: (b: boolean) => void;
  setSpacesOpen: (b: boolean) => void;
  setExpanded: (cwd: string, b: boolean) => void;
  setHomeCwd: (cwd: string) => void;
  setLoading: (b: boolean) => void;
  setError: (e: string | null) => void;
  setCurrent: (id: string | null) => void;
  setQuery: (q: string) => void;
  setFilterStatus: (s: SessionStatus | null) => void;
  setFilterDate: (d: string | null) => void;
  clearFilters: () => void;
  setShowArchived: (b: boolean) => void;

  setDraft: (id: string, text: string) => void;
   
  clearDraft: (id: string) => void;

  renameDraft: (oldId: string, newId: string) => void;

  upsert: (s: Partial<SessionSummary> & { sessionId: string }) => void;
   
  remove: (id: string) => void;
   
  markDeleted: (id: string) => void;
  unmarkDeleted: (id: string) => void;
  deletedIds: string[];

  migrateSession: (oldId: string, newId: string) => void;
}

export function selectHasFilter(s: { filterStatus: SessionStatus | null; filterDate: string | null }): boolean {
  return s.filterStatus !== null || s.filterDate !== null;
}

export function selectArchivedCount(s: { independent: SessionSummary[]; workspaceSessions: Record<string, SessionSummary[]> }): number {
  let count = 0;
  for (const session of s.independent) if (session.archived === true) count++;
  for (const list of Object.values(s.workspaceSessions)) {
    for (const session of list) if (session.archived === true) count++;
  }
  return count;
}

export const useSessionsStore = create<SessionsState>((set) => ({
  independent: [],
  workspaces: [],
  workspaceSessions: {},
  tasksOpen: true,
  spacesOpen: true,
  expanded: {},
  homeCwd: "",
  currentSessionId: null,
  loading: false,
  error: null,
  query: "",
  filterStatus: null,
  filterDate: null,
  showArchived: false,
  drafts: {},
  deletedIds: [],

  setIndependent: (independent) =>
    set((state) => ({
      independent: state.deletedIds.length === 0
        ? independent
        : independent.filter((session) => !isDeletedSession(state.deletedIds, session.sessionId)),
    })),
  setWorkspaces: (workspaces) => set({ workspaces }),
  setWorkspaceSessions: (cwd, list) =>
    set((state) => {
      const existingKey = findMatchingWorkspaceKey(state.workspaceSessions, cwd);
      const nextSessions = state.deletedIds.length === 0
        ? list
        : list.filter((session) => !isDeletedSession(state.deletedIds, session.sessionId));
      const workspaceSessions = { ...state.workspaceSessions };
      if (existingKey && existingKey !== cwd) {
        delete workspaceSessions[existingKey];
      }
      workspaceSessions[cwd] = nextSessions;
      return { workspaceSessions };
    }),
  setTasksOpen: (tasksOpen) => set({ tasksOpen }),
  setSpacesOpen: (spacesOpen) => set({ spacesOpen }),
  setExpanded: (cwd, b) =>
    set((state) => ({ expanded: { ...state.expanded, [cwd]: b } })),
  setHomeCwd: (homeCwd) => set({ homeCwd }),
  setLoading: (loading) => set({ loading }),
  setError: (error) => set({ error }),
  setCurrent: (id) => set({ currentSessionId: id }),
  setQuery: (query) => set({ query }),
  setFilterStatus: (filterStatus) => set({ filterStatus }),
  setFilterDate: (filterDate) => set({ filterDate }),
  clearFilters: () => set({ filterStatus: null, filterDate: null }),
  setShowArchived: (showArchived) => set({ showArchived }),
  setDraft: (id, text) =>
    set((state) => {
       
      if (text === "") {
        if (!Object.prototype.hasOwnProperty.call(state.drafts, id)) return {};
        const next = { ...state.drafts };
        delete next[id];
        return { drafts: next };
      }
      if (state.drafts[id] === text) return {};
      return { drafts: { ...state.drafts, [id]: text } };
    }),
  clearDraft: (id) =>
    set((state) => {
      if (!Object.prototype.hasOwnProperty.call(state.drafts, id)) return {};
      const next = { ...state.drafts };
      delete next[id];
      return { drafts: next };
    }),

  renameDraft: (oldId, newId) =>
    set((state) => {
      if (oldId === newId) return {};
      if (!Object.prototype.hasOwnProperty.call(state.drafts, oldId)) return {};
      const next = { ...state.drafts };
      const moved = next[oldId];
      delete next[oldId];
      next[newId] = moved;
      return { drafts: next };
    }),

  upsert: (s) =>
    set((state) => {
      const id = s.sessionId;
      // Late pi events / replayed history must not resurrect a deleted chat.
      if (isDeletedSession(state.deletedIds, id)) return {};

      const iIdx = state.independent.findIndex((x) => x.sessionId === id);
      if (iIdx !== -1) {
        const independent = [...state.independent];
        independent[iIdx] = { ...independent[iIdx], ...s };
        return { independent };
      }

      for (const cwd of Object.keys(state.workspaceSessions)) {
        const list = state.workspaceSessions[cwd];
        const wIdx = list.findIndex((x) => x.sessionId === id);
        if (wIdx !== -1) {
          const next = [...list];
          next[wIdx] = { ...next[wIdx], ...s };
          return { workspaceSessions: { ...state.workspaceSessions, [cwd]: next } };
        }
      }

      const cwd = s.cwd ?? "";
      const normCwd = normalizeStorePath(cwd);
      const normHome = normalizeStorePath(state.homeCwd);
      const isInbox = !normCwd || normCwd === normHome;
      if (isInbox) {
        const inserted: SessionSummary = {
          title: "New Chat",
          cwd: state.homeCwd,
          ...s,

          updatedAt: s.updatedAt ?? new Date().toISOString(),
        };
        return { independent: [inserted, ...state.independent] };
      }

      const existingKey = findMatchingWorkspaceKey(state.workspaceSessions, cwd);
      const bucketKey = existingKey ?? cwd;
      const prevBucket = existingKey ? state.workspaceSessions[existingKey] ?? [] : [];
      const inserted: SessionSummary = {
        title: "New Chat",
        cwd: bucketKey,
        ...s,
        updatedAt: s.updatedAt ?? new Date().toISOString(),
      };
      return {
        workspaceSessions: {
          ...state.workspaceSessions,
          [bucketKey]: [inserted, ...prevBucket],
        },
      };
    }),

  remove: (id) =>
    set((state) => {
      const deletedIds = isDeletedSession(state.deletedIds, id)
        ? state.deletedIds
        : [...state.deletedIds, id];
      const independent = state.independent.filter((x) => x.sessionId !== id);

      let removedCwd: string | null = null;
      const workspaceSessions: Record<string, SessionSummary[]> = {};
      for (const cwd of Object.keys(state.workspaceSessions)) {
        const list = state.workspaceSessions[cwd];
        const next = list.filter((x) => x.sessionId !== id);
        workspaceSessions[cwd] = next;
        if (next.length !== list.length) removedCwd = cwd;
      }

      const workspaces =
        removedCwd == null
          ? state.workspaces
          : state.workspaces.map((w) =>
              w.cwd === removedCwd
                ? { ...w, sessionCount: Math.max(0, w.sessionCount - 1) }
                : w,
            );

      let drafts = state.drafts;
      if (Object.prototype.hasOwnProperty.call(state.drafts, id)) {
        drafts = { ...state.drafts };
        delete drafts[id];
      }

      return {
        independent,
        workspaceSessions,
        workspaces,
        drafts,
        deletedIds,
        currentSessionId:
          state.currentSessionId === id ? null : state.currentSessionId,
      };
    }),

  markDeleted: (id) =>
    set((state) => isDeletedSession(state.deletedIds, id)
      ? {}
      : { deletedIds: [...state.deletedIds, id] }),
  unmarkDeleted: (id) =>
    set((state) => isDeletedSession(state.deletedIds, id)
      ? { deletedIds: state.deletedIds.filter((value) => value !== id) }
      : {}),

  migrateSession: (oldId, newId) =>
    set((state) => {
      if (oldId === newId) return {};
      if (isDeletedSession(state.deletedIds, oldId)) {
        return isDeletedSession(state.deletedIds, newId)
          ? {}
          : { deletedIds: [...state.deletedIds, newId] };
      }
      let touched = false;
      let currentSessionId = state.currentSessionId;
       
      const independent = state.independent.map((entry) => {
        if (entry.sessionId !== oldId) return entry;
        touched = true;
        return { ...entry, sessionId: newId };
      });
       
      const workspaceSessions: Record<string, SessionSummary[]> = {};
      for (const cwd of Object.keys(state.workspaceSessions)) {
        workspaceSessions[cwd] = state.workspaceSessions[cwd].map((entry) => {
          if (entry.sessionId !== oldId) return entry;
          touched = true;
          return { ...entry, sessionId: newId };
        });
      }
       
      let drafts = state.drafts;
      if (Object.prototype.hasOwnProperty.call(state.drafts, oldId)) {
        touched = true;
        drafts = { ...state.drafts };
        const moved = drafts[oldId];
        delete drafts[oldId];
        drafts[newId] = moved;
      }
       
      if (currentSessionId === oldId) {
        touched = true;
        currentSessionId = newId;
      }
      if (!touched) return {};
      return { independent, workspaceSessions, drafts, currentSessionId };
    }),
}));

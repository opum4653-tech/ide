/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { create } from "zustand";

export interface PersistedFileDecision {
  path: string;
  action: "keep" | "undo";
  toolCallIds: string[];
  decidedAt: number;
}

export function normalizeReviewPath(rawPath: string, cwd?: string | null): string {
  const trimmed = rawPath.trim();
  if (!trimmed) return "";
  const isAbs = /^[A-Za-z]:[\\/]/.test(trimmed) || trimmed.startsWith("/") || trimmed.startsWith("\\");
  let combined = trimmed;
  if (!isAbs && cwd && cwd.trim()) {
    const base = cwd.trim().replace(/[\\/]+$/, "");
    const rel = trimmed.replace(/^[./\\]+/, "");
    combined = rel ? `${base}/${rel}` : base;
  }
  const unified = combined.replace(/\\/g, "/");
  const isWinAbs = /^[A-Za-z]:\//.test(unified);
  const rootPrefix = isWinAbs ? unified.slice(0, 3) : unified.startsWith("/") ? "/" : "";
  const body = unified.slice(rootPrefix.length);
  const stack: string[] = [];
  for (const seg of body.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === ".." && stack.length > 0 && stack[stack.length - 1] !== "..") {
      stack.pop();
    } else if (seg !== ".." || !rootPrefix) {
      stack.push(seg);
    }
  }
  const normalized = `${rootPrefix}${stack.join("/")}`;
  return /^[A-Za-z]:/.test(normalized) || (cwd && /^[A-Za-z]:/.test(cwd.trim()))
    ? normalized.toLowerCase()
    : normalized;
}

function mergeUniqueIds(existing: readonly string[] = [], incoming: readonly string[] = []): string[] {
  const seen = new Set<string>(existing);
  for (const id of incoming) {
    if (id) seen.add(id);
  }
  return [...seen];
}

export function findDecisionForFile(
  decisionsByPath: Readonly<Record<string, PersistedFileDecision>> | undefined,
  filePath: string,
  cwd?: string | null,
): PersistedFileDecision | undefined {
  if (!decisionsByPath || !filePath) return undefined;
  const key = normalizeReviewPath(filePath, cwd);
  if (decisionsByPath[key]) return decisionsByPath[key];

  const rawNorm = normalizeReviewPath(filePath);
  if (rawNorm && decisionsByPath[rawNorm]) return decisionsByPath[rawNorm];

  // Cross-format relative vs absolute fallback when cwd was omitted or differed on reload.
  const trimmedRel = rawNorm.replace(/^[./]+/, "");
  if (trimmedRel && !trimmedRel.split("/").includes("..")) {
    const suffix = `/${trimmedRel}`;
    const matches: PersistedFileDecision[] = [];
    for (const [candidateKey, record] of Object.entries(decisionsByPath)) {
      if (candidateKey === trimmedRel || candidateKey.endsWith(suffix)) {
        matches.push(record);
      }
    }
    if (matches.length === 1) return matches[0];
  }

  return undefined;
}

export function isFileChangePending(
  decisionsByPath: Readonly<Record<string, PersistedFileDecision>> | undefined,
  file: { path: string; toolCallIds?: readonly string[] },
  cwd?: string | null,
): boolean {
  const decision = findDecisionForFile(decisionsByPath, file.path, cwd);
  if (!decision) return true;
  const fileToolIds = file.toolCallIds ?? [];
  if (fileToolIds.length === 0 || decision.toolCallIds.length === 0) {
    return false;
  }
  return fileToolIds.some((id) => !decision.toolCallIds.includes(id));
}

export function isToolCallUndone(
  decisionsByPath: Readonly<Record<string, PersistedFileDecision>> | undefined,
  filePath: string,
  toolCallId?: string,
  cwd?: string | null,
): boolean {
  const decision = findDecisionForFile(decisionsByPath, filePath, cwd);
  if (!decision || decision.action !== "undo") return false;
  if (!toolCallId || decision.toolCallIds.length === 0) return true;
  return decision.toolCallIds.includes(toolCallId);
}

interface FileReviewStoreState {
  hydratedSessions: Readonly<Record<string, boolean>>;
  decisionsBySession: Readonly<Record<string, Readonly<Record<string, PersistedFileDecision>>>>;
  hydrateSession: (sessionId: string, decisions: readonly PersistedFileDecision[]) => void;
  recordDecisions: (
    sessionId: string,
    entries: ReadonlyArray<{ path: string; action: "keep" | "undo"; toolCallIds?: readonly string[] }>,
    cwd?: string | null,
  ) => void;
  clearSession: (sessionId: string) => void;
  resetAll: () => void;
}

export const useFileReviewStore = create<FileReviewStoreState>((set) => ({
  hydratedSessions: {},
  decisionsBySession: {},

  hydrateSession: (sessionId, decisions) => {
    if (!sessionId) return;
    set((s) => {
      const map: Record<string, PersistedFileDecision> = {};
      for (const item of decisions) {
        if (!item?.path) continue;
        const key = normalizeReviewPath(item.path);
        const prev = map[key];
        map[key] = {
          path: item.path,
          action: item.action,
          toolCallIds: mergeUniqueIds(prev?.toolCallIds, item.toolCallIds),
          decidedAt: Math.max(prev?.decidedAt ?? 0, item.decidedAt ?? 0),
        };
      }
      return {
        hydratedSessions: { ...s.hydratedSessions, [sessionId]: true },
        decisionsBySession: { ...s.decisionsBySession, [sessionId]: map },
      };
    });
  },

  recordDecisions: (sessionId, entries, cwd) => {
    if (!sessionId || entries.length === 0) return;
    set((s) => {
      const nextMap: Record<string, PersistedFileDecision> = {
        ...(s.decisionsBySession[sessionId] ?? {}),
      };
      const now = Date.now();
      for (const entry of entries) {
        if (!entry.path) continue;
        const key = normalizeReviewPath(entry.path, cwd);
        const existing = findDecisionForFile(nextMap, entry.path, cwd);
        const targetKey = existing ? normalizeReviewPath(existing.path) : key;
        nextMap[targetKey] = {
          path: existing?.path ?? entry.path,
          action: entry.action,
          toolCallIds: mergeUniqueIds(existing?.toolCallIds, entry.toolCallIds),
          decidedAt: now,
        };
      }
      return {
        hydratedSessions: { ...s.hydratedSessions, [sessionId]: true },
        decisionsBySession: { ...s.decisionsBySession, [sessionId]: nextMap },
      };
    });
  },

  clearSession: (sessionId) => {
    if (!sessionId) return;
    set((s) => {
      const hydrated = { ...s.hydratedSessions };
      delete hydrated[sessionId];
      const bySession = { ...s.decisionsBySession };
      delete bySession[sessionId];
      return { hydratedSessions: hydrated, decisionsBySession: bySession };
    });
  },

  resetAll: () => set({ hydratedSessions: {}, decisionsBySession: {} }),
}));

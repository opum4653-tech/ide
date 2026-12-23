/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { agentHome } from "@app/storage";
import { scrubSecretsFromText } from "../../../../../../packages/agents/tools/src/guard/security/secretScrubber";

export type BackgroundSessionState = "running" | "waiting-approval" | "completed" | "failed" | "stopped";

export interface BackgroundSessionRecord {
  sessionId: string;
  title: string;
  cwd?: string;
  state: BackgroundSessionState;
  startedAt: number;
  updatedAt: number;
  finishedAt?: number;
  unread: boolean;
  summary?: string;
}

const ACTIVE_STATES: ReadonlySet<BackgroundSessionState> = new Set(["running", "waiting-approval"]);
const VALID_STATES: ReadonlySet<string> = new Set(["running", "waiting-approval", "completed", "failed", "stopped"]);
const MAX_RECORDS = 50;
const MAX_TITLE_CHARS = 200;
const MAX_SUMMARY_CHARS = 500;

let records: Map<string, BackgroundSessionRecord> | null = null;
let storePathOverride: string | null = null;
let emitEvent: (channel: string, payload: unknown) => void = () => undefined;

export function configureBackgroundEvents(emit: (channel: string, payload: unknown) => void): void {
  emitEvent = emit;
}

export function __setBackgroundRegistryPathForTest(path: string | null): void {
  storePathOverride = path;
  records = null;
  emitEvent = () => undefined;
}

function storePath(): string {
  return storePathOverride ?? join(agentHome(), "background-sessions.json");
}

function normalizeRecord(raw: unknown): BackgroundSessionRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.sessionId !== "string" || !rec.sessionId.trim()) return null;
  if (typeof rec.state !== "string" || !VALID_STATES.has(rec.state)) return null;
  const startedAt = typeof rec.startedAt === "number" && Number.isFinite(rec.startedAt) ? rec.startedAt : Date.now();
  const updatedAt = typeof rec.updatedAt === "number" && Number.isFinite(rec.updatedAt) ? rec.updatedAt : startedAt;
  return {
    sessionId: rec.sessionId,
    title: typeof rec.title === "string" && rec.title.trim() ? rec.title.slice(0, MAX_TITLE_CHARS) : "Background session",
    ...(typeof rec.cwd === "string" && rec.cwd ? { cwd: rec.cwd } : {}),
    state: rec.state as BackgroundSessionState,
    startedAt,
    updatedAt,
    ...(typeof rec.finishedAt === "number" ? { finishedAt: rec.finishedAt } : {}),
    unread: rec.unread === true,
    ...(typeof rec.summary === "string" && rec.summary ? { summary: rec.summary.slice(0, MAX_SUMMARY_CHARS) } : {}),
  };
}

function load(): Map<string, BackgroundSessionRecord> {
  if (records) return records;
  records = new Map();
  try {
    const parsed = JSON.parse(readFileSync(storePath(), "utf8")) as { sessions?: unknown };
    if (Array.isArray(parsed.sessions)) {
      for (const item of parsed.sessions) {
        const record = normalizeRecord(item);
        if (record) records.set(record.sessionId, record);
      }
    }
  } catch {
    // Missing or corrupt store starts empty.
  }
  return records;
}

function persist(): void {
  const map = load();
  const list = [...map.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  while (list.length > MAX_RECORDS) {
    const oldest = list.pop();
    if (oldest) map.delete(oldest.sessionId);
  }
  const path = storePath();
  try {
    mkdirSync(dirname(path), { recursive: true });
    const payload = JSON.stringify({ version: 1, sessions: list }, null, 2);
    const tmp = `${path}.tmp`;
    try {
      writeFileSync(tmp, payload, "utf8");
      renameSync(tmp, path);
    } catch {
      writeFileSync(path, payload, "utf8");
    }
  } catch (error) {
    console.warn("[background-registry] persist failed", error);
  }
}

function emitChanged(): void {
  emitEvent("app://background-sessions-changed", { sessions: listBackgroundSessions() });
}

function cleanSummary(summary?: string): string | undefined {
  if (!summary || !summary.trim()) return undefined;
  return scrubSecretsFromText(summary.trim()).text.slice(0, MAX_SUMMARY_CHARS);
}

export function listBackgroundSessions(): BackgroundSessionRecord[] {
  return [...load().values()]
    .map((record) => ({ ...record }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getBackgroundSession(sessionId: string): BackgroundSessionRecord | undefined {
  const record = load().get(sessionId);
  return record ? { ...record } : undefined;
}

export function recordBackgroundDetach(input: { sessionId: string; cwd?: string; title?: string }): BackgroundSessionRecord {
  const map = load();
  const now = Date.now();
  const existing = map.get(input.sessionId);
  const wasActive = existing ? ACTIVE_STATES.has(existing.state) : false;
  const title = (input.title?.trim() || existing?.title || "Background session").slice(0, MAX_TITLE_CHARS);
  const cwd = input.cwd ?? existing?.cwd;
  const record: BackgroundSessionRecord = {
    sessionId: input.sessionId,
    title,
    ...(cwd ? { cwd } : {}),
    state: "running",
    startedAt: wasActive && existing ? existing.startedAt : now,
    updatedAt: now,
    unread: false,
  };
  map.set(input.sessionId, record);
  persist();
  emitChanged();
  return { ...record };
}

export function markBackgroundWaitingApproval(sessionId: string): void {
  const map = load();
  const record = map.get(sessionId);
  if (!record || record.state !== "running") return;
  record.state = "waiting-approval";
  record.updatedAt = Date.now();
  persist();
  emitChanged();
}

export function clearBackgroundWaitingApproval(sessionId: string): void {
  const map = load();
  const record = map.get(sessionId);
  if (!record || record.state !== "waiting-approval") return;
  record.state = "running";
  record.updatedAt = Date.now();
  persist();
  emitChanged();
}

export function completeBackgroundSession(
  sessionId: string,
  state: "completed" | "failed" | "stopped",
  summary?: string,
): BackgroundSessionRecord | null {
  const map = load();
  const record = map.get(sessionId);
  if (!record || !ACTIVE_STATES.has(record.state)) return null;
  const now = Date.now();
  record.state = state;
  record.finishedAt = now;
  record.updatedAt = now;
  record.unread = state !== "stopped";
  const cleaned = cleanSummary(summary);
  if (cleaned) record.summary = cleaned;
  persist();
  emitChanged();
  if (state === "completed" || state === "failed") {
    emitEvent("pi://notification", {
      sessionId,
      type: state === "failed" ? "error" : "info",
      message: `Background session "${record.title}" ${state === "failed" ? "failed" : "finished"}.`,
    });
  }
  return { ...record };
}

export function markBackgroundRead(sessionId: string): BackgroundSessionRecord | null {
  const map = load();
  const record = map.get(sessionId);
  if (!record) return null;
  if (record.unread) {
    record.unread = false;
    persist();
    emitChanged();
  }
  return { ...record };
}

export function removeBackgroundSession(sessionId: string): boolean {
  const map = load();
  if (!map.delete(sessionId)) return false;
  persist();
  emitChanged();
  return true;
}

export function reconcileBackgroundOnBoot(): number {
  const map = load();
  const now = Date.now();
  let changed = 0;
  for (const record of map.values()) {
    if (!ACTIVE_STATES.has(record.state)) continue;
    record.state = "stopped";
    record.finishedAt = now;
    record.updatedAt = now;
    record.unread = false;
    record.summary = "Interrupted by app restart. Transcript is kept; resume manually if needed.";
    changed += 1;
  }
  if (changed > 0) {
    persist();
    emitChanged();
  }
  return changed;
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type AuditOutcome = "allow" | "deny" | "success" | "failure" | "info";
export type AuditSource = "renderer" | "main" | "ipc" | "plugin" | "casdoor";

export interface AuditEvent {
  id: string;
  at: string;
  event: string;
  outcome: AuditOutcome;
  source: AuditSource;
  subject?: string;
  detail?: Record<string, unknown>;
  hash?: string;
}

export interface AuditFilters {
   
  sources: ReadonlyArray<AuditSource>;
   
  outcomes: ReadonlyArray<AuditOutcome>;
   
  eventQuery: string;
   
  subjectQuery: string;
   
  fromIso?: string;
  toIso?: string;
}

export const AUDIT_OUTCOMES: readonly AuditOutcome[] = ["allow", "deny", "success", "failure", "info"];
export const AUDIT_SOURCES: readonly AuditSource[] = ["renderer", "main", "ipc", "plugin", "casdoor"];

export const OUTCOME_LABEL: Record<AuditOutcome, string> = {
  allow: "Allow",
  deny: "Deny",
  success: "Success",
  failure: "Failure",
  info: "Info",
};

export const SOURCE_LABEL: Record<AuditSource, string> = {
  renderer: "Renderer",
  main: "Main",
  ipc: "IPC",
  plugin: "Plugin",
  casdoor: "Casdoor",
};

export const EMPTY_FILTERS: AuditFilters = {
  sources: [],
  outcomes: [],
  eventQuery: "",
  subjectQuery: "",
};

export function filterAuditEvents(events: ReadonlyArray<AuditEvent>, filters: AuditFilters): AuditEvent[] {
  const sourceSet = new Set(filters.sources);
  const outcomeSet = new Set(filters.outcomes);
  const eventLower = filters.eventQuery.trim().toLowerCase();
  const subjectLower = filters.subjectQuery.trim().toLowerCase();
  const fromMs = filters.fromIso ? Date.parse(filters.fromIso) : Number.NEGATIVE_INFINITY;
  const toMs = filters.toIso ? Date.parse(filters.toIso) : Number.POSITIVE_INFINITY;
  const out: AuditEvent[] = [];
  for (const e of events) {
    if (sourceSet.size > 0 && !sourceSet.has(e.source)) continue;
    if (outcomeSet.size > 0 && !outcomeSet.has(e.outcome)) continue;
    if (eventLower && !e.event.toLowerCase().includes(eventLower)) continue;
    if (subjectLower && !(e.subject ?? "").toLowerCase().includes(subjectLower)) continue;
    const atMs = Date.parse(e.at);
    if (Number.isFinite(atMs)) {
      if (atMs < fromMs || atMs > toMs) continue;
    }
    out.push(e);
  }
  return out;
}

export interface AuditSummary {
  total: number;
  bySource: Record<AuditSource, number>;
  byOutcome: Record<AuditOutcome, number>;
}

export function summarizeAuditEvents(events: ReadonlyArray<AuditEvent>): AuditSummary {
  const bySource = Object.fromEntries(AUDIT_SOURCES.map((s) => [s, 0])) as Record<AuditSource, number>;
  const byOutcome = Object.fromEntries(AUDIT_OUTCOMES.map((o) => [o, 0])) as Record<AuditOutcome, number>;
  for (const e of events) {
    bySource[e.source] = (bySource[e.source] ?? 0) + 1;
    byOutcome[e.outcome] = (byOutcome[e.outcome] ?? 0) + 1;
  }
  return { total: events.length, bySource, byOutcome };
}

export function formatAuditAt(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function formatAuditDetail(detail?: Record<string, unknown>): string {
  if (!detail) return "—";
  try {
    return JSON.stringify(detail);
  } catch {
    return "[unserializable]";
  }
}

export function toggleSource(filters: AuditFilters, source: AuditSource): AuditFilters {
  const set = new Set(filters.sources);
  if (set.has(source)) set.delete(source);
  else set.add(source);
  return { ...filters, sources: Array.from(set) };
}

export function toggleOutcome(filters: AuditFilters, outcome: AuditOutcome): AuditFilters {
  const set = new Set(filters.outcomes);
  if (set.has(outcome)) set.delete(outcome);
  else set.add(outcome);
  return { ...filters, outcomes: Array.from(set) };
}

export function isFiltersEmpty(filters: AuditFilters): boolean {
  return filters.sources.length === 0
    && filters.outcomes.length === 0
    && filters.eventQuery.trim() === ""
    && filters.subjectQuery.trim() === ""
    && !filters.fromIso
    && !filters.toIso;
}

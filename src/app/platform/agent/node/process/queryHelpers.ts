/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from "node:crypto";

export type SessionQueryHeader = {
  id: string;
  cwd?: string;
  title?: string;
  name?: string;
  timestamp?: string;
  createdAt?: number;
  created?: string;
  parentSessionId?: string;
  modified?: string;
  messageCount?: number;
  firstMessage?: string;
  allMessagesText?: string;
};

export type SessionQuerySessionRecord = {
  header: SessionQueryHeader;
  live: boolean;
  persisted: boolean;
};

export type SessionQueryEventRecord = {
  sessionId: string;
  seq: number;
  entryId?: string;
  parentSeq?: number;
  fromSeq?: number;
  type: string;
  time: number;
  surface: "current" | "shadowed" | "log-only";
  replacedBy?: number;
  replacedEventSeqs?: number[];
  sourceEventSeqs?: number[];
  surfaceOp?: "append" | { op: "replace"; start: number; end: number };
  text?: string;
  payload?: unknown;
};

export type SessionQueryFilter =
  | { kind: "id"; values: readonly string[] }
  | { kind: "cwd"; values: readonly (string | null)[] }
  | { kind: "created-at"; from?: number; to?: number }
  | { kind: "parent"; values: readonly (string | null)[] }
  | { kind: "availability"; values: readonly ("live" | "persisted")[] }
  | { kind: "type"; values: readonly string[] }
  | { kind: "surface"; values: readonly ("current" | "shadowed" | "log-only")[] }
  | { kind: "seq" | "time"; from?: number; to?: number }
  | { kind: "text"; text: string };

export type SessionQueryRequest = {
  query: string;
  sessionFilters?: readonly SessionQueryFilter[];
  eventFilters?: readonly SessionQueryFilter[];
  workspaceId?: string;
  limit?: number;
  cursor?: string;
};

export type SessionQueryErrorCode =
  | "SESSION_QUERY_ABORTED"
  | "SESSION_QUERY_INVALID_CURSOR"
  | "SESSION_QUERY_INVALID_FILTER"
  | "SESSION_QUERY_INVALID_LIMIT"
  | "SESSION_QUERY_INVALID_QUERY"
  | "SESSION_QUERY_INVALID_WINDOW"
  | "SESSION_QUERY_EVENT_NOT_FOUND"
  | "SESSION_QUERY_SESSION_NOT_FOUND"
  | "SESSION_QUERY_WORKSPACE_NOT_FOUND"
  | "SESSION_QUERY_WORKSPACE_AUTHORIZATION_UNAVAILABLE"
  | "SESSION_QUERY_INVALID_SURFACE"
  | "SESSION_QUERY_INVALID_LINEAGE"
  | "SESSION_QUERY_STALE_CURSOR";

export class SessionQueryError extends Error {
  readonly code: SessionQueryErrorCode;
  readonly details: Record<string, unknown>;

  constructor(code: SessionQueryErrorCode, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = "SessionQueryError";
    this.code = code;
    this.details = details;
  }
}

export type SessionQueryEventWindow = {
  session: SessionQueryHeader;
  target: SessionQueryEventRecord;
  events: SessionQueryEventRecord[];
  startSeq: number;
  endSeq: number;
};

export type SessionQuerySurfaceSnapshot = {
  session: SessionQueryHeader;
  capturedThroughSeq: number | null;
  events: SessionQueryEventRecord[];
};

export type SessionQueryEventTrace = {
  session: SessionQueryHeader;
  target: SessionQueryEventRecord;
  replacedBy?: number;
  replacementChain: number[];
  replacedEventSeqs: number[];
  sourceEventSeqs: number[];
  derivedEventSeqs: number[];
};

export type SessionQueryLineageNode = {
  session: SessionQuerySessionRecord;
  descendants: SessionQueryLineageNode[];
};

export type SessionQueryLineageTrace = {
  target: SessionQuerySessionRecord;
  ancestors: SessionQuerySessionRecord[];
  descendants: SessionQueryLineageNode[];
  complete: boolean;
  root?: SessionQuerySessionRecord;
  unresolvedParentId?: string;
};

export function queryText(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.map(queryText).join(" ");
  if (typeof value === "object") return Object.values(value as Record<string, unknown>).map(queryText).join(" ");
  return String(value);
}

export function searchableText(value: unknown): string {
  return queryText(value).trim().replace(/\s+/gu, " ").toLocaleLowerCase();
}

export function eventText(value: { type: string; message?: unknown; data?: unknown; name?: unknown; payload?: unknown }): string {
  const message = value.message && typeof value.message === "object" ? value.message as Record<string, unknown> : undefined;
  const content = message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((part) => {
      if (typeof part === "string") return part;
      if (!part || typeof part !== "object") return "";
      const item = part as { type?: unknown; text?: unknown; content?: unknown };
      return item.type === "text" && typeof item.text === "string" ? item.text : typeof item.content === "string" ? item.content : "";
    }).filter(Boolean).join(" ");
  }
  if (value.type === "compaction" || value.type === "branch_summary") return queryText(value);
  return queryText(value.data ?? value.name ?? value.payload ?? message?.content ?? "");
}

type QueryCursor = { version: 2; offset: number; queryFingerprint: string; corpusFingerprint: string };

export function cursorFingerprint(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("base64url");
}

export function queryCursor(value: unknown, queryFingerprint?: string, corpusFingerprint?: string): number {
  if (value === undefined) return 0;
  if (typeof value !== "string" || !value || !/^[A-Za-z0-9_-]+$/u.test(value)) {
    throw new SessionQueryError("SESSION_QUERY_INVALID_CURSOR", "session-query cursor must be a base64url string");
  }
  try {
    const decoded = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Partial<QueryCursor>;
    if (decoded.version !== 2) throw new Error("unsupported cursor version");
    if (typeof decoded.offset !== "number" || !Number.isSafeInteger(decoded.offset) || decoded.offset < 0) throw new Error("invalid cursor offset");
    if (typeof decoded.queryFingerprint !== "string" || typeof decoded.corpusFingerprint !== "string") throw new Error("cursor fingerprint is missing");
    if (queryFingerprint !== undefined && decoded.queryFingerprint !== queryFingerprint) {
      throw new SessionQueryError("SESSION_QUERY_STALE_CURSOR", "session-query cursor does not match this query");
    }
    if (corpusFingerprint !== undefined && decoded.corpusFingerprint !== corpusFingerprint) {
      throw new SessionQueryError("SESSION_QUERY_STALE_CURSOR", "session-query cursor is stale");
    }
    return decoded.offset;
  } catch (error) {
    if (error instanceof SessionQueryError) throw error;
    throw new SessionQueryError("SESSION_QUERY_INVALID_CURSOR", "session-query cursor is invalid", { cause: String(error) });
  }
}

export function nextQueryCursor(offset: number, total: number, queryFingerprint: string, corpusFingerprint: string): string | undefined {
  if (offset >= total) return undefined;
  const cursor: QueryCursor = { version: 2, offset, queryFingerprint, corpusFingerprint };
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

function filterRange(value: number, filter: { from?: number; to?: number }): boolean {
  return (filter.from === undefined || value >= filter.from) && (filter.to === undefined || value <= filter.to);
}

export function queryFilterSession(record: SessionQuerySessionRecord, filter: SessionQueryFilter): boolean {
  if (filter.kind === "id") return filter.values.includes(record.header.id);
  if (filter.kind === "cwd") return filter.values.includes(record.header.cwd ?? null);
  if (filter.kind === "created-at") return filterRange(record.header.createdAt ?? (Date.parse(record.header.timestamp ?? "") || 0), filter);
  if (filter.kind === "parent") return filter.values.includes(record.header.parentSessionId ?? null);
  if (filter.kind === "availability") return filter.values.some((value) => value === "live" ? record.live : record.persisted);
  return true;
}

export function queryFilterEvent(event: SessionQueryEventRecord, filter: SessionQueryFilter): boolean {
  if (filter.kind === "type") return filter.values.includes(event.type);
  if (filter.kind === "seq" || filter.kind === "time") return filterRange(filter.kind === "seq" ? event.seq : event.time, filter);
  if (filter.kind === "text") return searchableText(event.text).includes(searchableText(filter.text));
  if (filter.kind === "surface") return filter.values.includes(event.surface);
  return true;
}

const surfaceEventTypes = new Set(["user/message", "assistant/message", "tool/result"]);

export function projectSurfaceEvents(events: SessionQueryEventRecord[]): SessionQueryEventRecord[] {
  const canonical = events.some((event) => event.surfaceOp !== undefined);
  if (!canonical) {
    const hasNinsorEntries = events.some((event) => event.type === "message" || event.type === "compaction" || event.type === "branch_summary" || event.type === "custom");
    return events.map((event) => ({ ...event, surface: hasNinsorEntries ? event.type === "message" ? "current" : "log-only" : "current" }));
  }

  const nodes: number[] = [];
  const replacedBy = new Map<number, number>();
  const replacedEventSeqs = new Map<number, number[]>();
  const current = new Set<number>();
  for (const [index, event] of events.entries()) {
    if (event.seq !== index) throw new SessionQueryError("SESSION_QUERY_INVALID_SURFACE", `event sequence ${event.seq} is not contiguous; expected ${index}`);
    const eligible = surfaceEventTypes.has(event.type);
    if (!eligible && event.surfaceOp !== undefined) throw new SessionQueryError("SESSION_QUERY_INVALID_SURFACE", `event ${event.seq} is not surface-eligible`);
    if (eligible && event.surfaceOp === undefined) throw new SessionQueryError("SESSION_QUERY_INVALID_SURFACE", `event ${event.seq} is missing surface operation`);
    if (!eligible) continue;
    if (event.surfaceOp === "append") {
      nodes.push(event.seq);
      continue;
    }
    const operation = event.surfaceOp;
    if (!operation || operation.op !== "replace" || !Number.isSafeInteger(operation.start) || !Number.isSafeInteger(operation.end)) {
      throw new SessionQueryError("SESSION_QUERY_INVALID_SURFACE", `event ${event.seq} has an invalid surface operation`);
    }
    const start = nodes.indexOf(operation.start);
    const end = nodes.indexOf(operation.end);
    if (start < 0 || end < start) throw new SessionQueryError("SESSION_QUERY_INVALID_SURFACE", `event ${event.seq} replaces a missing surface range`);
    const shadowed = nodes.slice(start, end + 1);
    const sources = event.sourceEventSeqs ?? [];
    if (sources.some((seq) => !Number.isSafeInteger(seq) || seq < 0 || seq >= event.seq)) {
      throw new SessionQueryError("SESSION_QUERY_INVALID_SURFACE", `event ${event.seq} cites an invalid source sequence`);
    }
    if (new Set(sources).size !== sources.length) throw new SessionQueryError("SESSION_QUERY_INVALID_SURFACE", `event ${event.seq} cites duplicate source sequences`);
    if (!shadowed.every((seq) => sources.includes(seq))) throw new SessionQueryError("SESSION_QUERY_INVALID_SURFACE", `event ${event.seq} does not cite every shadowed source`);
    nodes.splice(start, shadowed.length, event.seq);
    replacedEventSeqs.set(event.seq, shadowed);
    for (const seq of shadowed) replacedBy.set(seq, event.seq);
  }
  for (const seq of nodes) current.add(seq);
  return events.map((event) => ({
    ...event,
    surface: current.has(event.seq) ? "current" : replacedBy.has(event.seq) ? "shadowed" : "log-only",
    ...(replacedBy.has(event.seq) ? { replacedBy: replacedBy.get(event.seq) } : {}),
    ...(replacedEventSeqs.has(event.seq) ? { replacedEventSeqs: replacedEventSeqs.get(event.seq) } : {}),
  }));
}

export function projectNinsorBranchSurface(
  events: SessionQueryEventRecord[],
  entries: readonly { id?: unknown; parentId?: unknown; type?: unknown; firstKeptEntryId?: unknown; fromId?: unknown }[],
): SessionQueryEventRecord[] {
  const idToSeq = new Map<string, number>();
  for (const [seq, entry] of entries.entries()) {
    if (typeof entry.id !== "string" || !entry.id) throw new SessionQueryError("SESSION_QUERY_INVALID_LINEAGE", `Pi entry ${seq} has no id`, { seq });
    if (idToSeq.has(entry.id)) throw new SessionQueryError("SESSION_QUERY_INVALID_LINEAGE", `Pi entry id ${entry.id} is duplicated`, { entryId: entry.id });
    idToSeq.set(entry.id, seq);
  }
  const leafSeq = entries.length - 1;
  const activePath: number[] = [];
  const active = new Set<number>();
  const seen = new Set<string>();
  let currentSeq: number | undefined = leafSeq;
  while (currentSeq !== undefined) {
    const current = entries[currentSeq];
    if (!current || typeof current.id !== "string") throw new SessionQueryError("SESSION_QUERY_INVALID_LINEAGE", `Pi entry ${currentSeq} is missing`, { seq: currentSeq });
    if (seen.has(current.id)) throw new SessionQueryError("SESSION_QUERY_INVALID_LINEAGE", `Pi entry lineage contains a cycle at ${current.id}`, { entryId: current.id });
    seen.add(current.id);
    activePath.unshift(currentSeq);
    active.add(currentSeq);
    if (current.parentId === null || current.parentId === undefined) break;
    if (typeof current.parentId !== "string" || !idToSeq.has(current.parentId)) {
      throw new SessionQueryError("SESSION_QUERY_INVALID_LINEAGE", `Pi entry ${current.id} references a missing parent`, { entryId: current.id, parentId: current.parentId });
    }
    currentSeq = idToSeq.get(current.parentId);
  }
  const activeCompaction = [...activePath].reverse().find((seq) => entries[seq]?.type === "compaction");
  let retainedStart = 0;
  const replacedBy = new Map<number, number>();
  if (activeCompaction !== undefined) {
    const compaction = entries[activeCompaction];
    if (typeof compaction.firstKeptEntryId !== "string") {
      throw new SessionQueryError("SESSION_QUERY_INVALID_LINEAGE", `Pi compaction ${compaction.id} has no firstKeptEntryId`, { entryId: compaction.id });
    }
    const keptSeq = idToSeq.get(compaction.firstKeptEntryId);
    const compactionPathIndex = activePath.indexOf(activeCompaction);
    const keptPathIndex = keptSeq === undefined ? -1 : activePath.indexOf(keptSeq);
    if (keptPathIndex < 0 || keptPathIndex >= compactionPathIndex) {
      throw new SessionQueryError("SESSION_QUERY_INVALID_LINEAGE", `Pi compaction ${compaction.id} has an invalid firstKeptEntryId`, { entryId: compaction.id, firstKeptEntryId: compaction.firstKeptEntryId });
    }
    retainedStart = keptPathIndex;
    for (const seq of activePath.slice(0, retainedStart)) {
      if (entries[seq]?.type === "message") replacedBy.set(seq, activeCompaction);
    }
  }
  const activeSurface = new Set<number>();
  for (const seq of activePath.slice(retainedStart)) {
    const type = entries[seq]?.type;
    if (type === "message" || type === "compaction") activeSurface.add(seq);
  }
  const replacedEventSeqs = activeCompaction === undefined ? undefined : [...replacedBy.keys()].sort((left, right) => left - right);
  return events.map((event) => {
    const entry = entries[event.seq];
    const isMessage = entry?.type === "message";
    const surface = activeSurface.has(event.seq) ? "current" : isMessage && active.has(event.seq) ? "shadowed" : "log-only";
    return {
      ...event,
      surface,
      ...(typeof entry?.id === "string" ? { entryId: entry.id } : {}),
      ...(typeof entry?.fromId === "string" && idToSeq.has(entry.fromId) ? { fromSeq: idToSeq.get(entry.fromId) } : {}),
      ...(replacedBy.has(event.seq) ? { replacedBy: replacedBy.get(event.seq) } : {}),
      ...(event.seq === activeCompaction && replacedEventSeqs?.length ? { replacedEventSeqs } : {}),
    };
  });
}

function validateFilter(filter: unknown, index: number, scope: "session" | "event"): asserts filter is SessionQueryFilter {
  if (!filter || typeof filter !== "object" || Array.isArray(filter)) {
    throw new SessionQueryError("SESSION_QUERY_INVALID_FILTER", `${scope}-query filter[${index}] must be an object`);
  }
  const value = filter as Record<string, unknown>;
  const allowed = scope === "session" ? ["id", "cwd", "created-at", "parent", "availability"] : ["type", "seq", "time", "surface", "text"];
  if (typeof value.kind !== "string" || !allowed.includes(value.kind)) {
    throw new SessionQueryError("SESSION_QUERY_INVALID_FILTER", `${scope}-query filter[${index}].kind is invalid`);
  }
  if (["id", "cwd", "parent", "availability", "type", "surface"].includes(value.kind)) {
    if (!Array.isArray(value.values) || value.values.length === 0) {
      throw new SessionQueryError("SESSION_QUERY_INVALID_FILTER", `${scope}-query filter[${index}].values must be a non-empty array`);
    }
    if (value.values.some((item) => typeof item !== "string" && item !== null)) {
      throw new SessionQueryError("SESSION_QUERY_INVALID_FILTER", `${scope}-query filter[${index}].values contains an invalid value`);
    }
  }
  if (value.kind === "text" && typeof value.text !== "string") {
    throw new SessionQueryError("SESSION_QUERY_INVALID_FILTER", `${scope}-query filter[${index}].text must be text`);
  }
  if (value.kind === "created-at" || value.kind === "seq" || value.kind === "time") {
    for (const key of ["from", "to"] as const) {
      if (value[key] !== undefined && (typeof value[key] !== "number" || !Number.isFinite(value[key]) || value[key] < 0)) {
        throw new SessionQueryError("SESSION_QUERY_INVALID_FILTER", `${scope}-query filter[${index}].${key} must be non-negative`);
      }
    }
    if (typeof value.from === "number" && typeof value.to === "number" && value.from > value.to) {
      throw new SessionQueryError("SESSION_QUERY_INVALID_FILTER", `${scope}-query filter[${index}] has an inverted range`);
    }
  }
}

export function validateFilters(filters: readonly SessionQueryFilter[] | undefined, scope: "session" | "event"): void {
  if (filters === undefined) return;
  if (!Array.isArray(filters)) throw new SessionQueryError("SESSION_QUERY_INVALID_FILTER", `${scope}-query filters must be an array`);
  filters.forEach((filter, index) => validateFilter(filter, index, scope));
}

export function validateLimit(value: unknown): number {
  if (value === undefined) return 20;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > 100) {
    throw new SessionQueryError("SESSION_QUERY_INVALID_LIMIT", "session-query limit must be an integer between 1 and 100");
  }
  return value;
}

export function validateRequest(request: SessionQueryRequest, requireQuery = true): void {
  if (!request || typeof request !== "object" || Array.isArray(request)) {
    throw new SessionQueryError("SESSION_QUERY_INVALID_QUERY", "session-query request must be an object");
  }
  if (requireQuery && typeof request.query !== "string") {
    throw new SessionQueryError("SESSION_QUERY_INVALID_QUERY", "session-query query must be text");
  }
  if (request.workspaceId !== undefined && (typeof request.workspaceId !== "string" || !request.workspaceId.trim())) {
    throw new SessionQueryError("SESSION_QUERY_INVALID_FILTER", "session-query workspaceId must be a non-empty string");
  }
  validateFilters(request.sessionFilters, "session");
  validateFilters(request.eventFilters, "event");
  validateLimit(request.limit);
  queryCursor(request.cursor);
}

export function requestFingerprint(request: SessionQueryRequest): string {
  const { cursor: _cursor, ...withoutCursor } = request;
  return cursorFingerprint(withoutCursor);
}

export function queryHeader(value: SessionQueryHeader): SessionQueryHeader {
  const createdAt = value.createdAt ?? ((typeof value.created === "string" ? Date.parse(value.created) : 0) || (typeof value.timestamp === "string" ? Date.parse(value.timestamp) : 0));
  return { ...value, ...(createdAt > 0 ? { createdAt } : {}) };
}

export function buildLineageDescendants(rows: readonly SessionQuerySessionRecord[], sessionId: string): SessionQueryLineageNode[] {
  const children = new Map<string, SessionQuerySessionRecord[]>();
  for (const row of rows) {
    const parent = row.header.parentSessionId;
    if (!parent) continue;
    const list = children.get(parent) ?? [];
    list.push(row);
    children.set(parent, list);
  }
  for (const list of children.values()) {
    list.sort((left, right) => (left.header.createdAt ?? 0) - (right.header.createdAt ?? 0) || left.header.id.localeCompare(right.header.id));
  }
  const build = (id: string, path: Set<string>): SessionQueryLineageNode[] => {
    const result: SessionQueryLineageNode[] = [];
    for (const child of children.get(id) ?? []) {
      if (path.has(child.header.id)) {
        throw new SessionQueryError("SESSION_QUERY_INVALID_LINEAGE", `session lineage contains a cycle at ${child.header.id}`, { sessionId: child.header.id });
      }
      const nextPath = new Set(path);
      nextPath.add(child.header.id);
      result.push({ session: child, descendants: build(child.header.id, nextPath) });
    }
    return result;
  };
  return build(sessionId, new Set([sessionId]));
}

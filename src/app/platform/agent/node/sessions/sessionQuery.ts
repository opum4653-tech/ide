/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { AppService, type Context } from "@app/cordis";
import type { AgentHostRuntime, RuntimeContext, SessionFacade, WorkspaceAuthorizationSnapshot } from "../process/processTypes";
import {
  buildLineageDescendants,
  cursorFingerprint,
  eventText,
  nextQueryCursor,
  projectNinsorBranchSurface,
  projectSurfaceEvents,
  queryCursor,
  queryFilterEvent,
  queryFilterSession,
  queryHeader,
  queryText,
  requestFingerprint,
  searchableText,
  SessionQueryError,
  validateFilters,
  validateLimit,
  validateRequest,
  type SessionQueryEventRecord,
  type SessionQueryEventTrace,
  type SessionQueryEventWindow,
  type SessionQueryFilter,
  type SessionQueryHeader,
  type SessionQueryLineageTrace,
  type SessionQueryRequest,
  type SessionQuerySessionRecord,
  type SessionQuerySurfaceSnapshot,
} from "../process/queryHelpers";

export class DeepSeekSessionQueryService extends AppService {
  static override provide = "sessionQuery";
  static inject = ["sessions", "eventLog"];
  private readonly context: RuntimeContext;

  constructor(ctx: Context) {
    super(ctx, "sessionQuery");
    this.context = ctx as RuntimeContext;
    ctx.set("sessionQuery", this);
    ctx.root.set("sessionQuery", this);
    ctx.effect(() => () => {
      if (ctx.get("sessionQuery") === this) ctx.set("sessionQuery", undefined);
      if (ctx.root.get("sessionQuery") === this) ctx.root.set("sessionQuery", undefined);
    }, "dsh-session-query.service");
  }

  private host(): AgentHostRuntime {
    const host = this.context.get("agentHost") as AgentHostRuntime | undefined;
    if (!host) throw new Error("dsh-session-query: Pi host is unavailable");
    return host;
  }

  private async headers(): Promise<SessionQueryHeader[]> {
    const host = this.host();
    const rows = host.listSessionInfos
      ? await host.listSessionInfos()
      : host.listSessionHeaders ? await host.listSessionHeaders() : [];
    return rows.map((row) => ({ ...row, id: row.id, ...(row.parentSessionId ? { parentSessionId: row.parentSessionId } : {}) }));
  }

  private async workspaceSessionIds(workspaceId: string | undefined): Promise<Set<string> | undefined> {
    if (workspaceId === undefined) return undefined;
    const registry = this.context.get("workspaceRegistry") as {
      authorizeSessionQueryWorkspace?: (id: string) => Promise<WorkspaceAuthorizationSnapshot>;
    } | undefined;
    if (registry?.authorizeSessionQueryWorkspace) {
      const snapshot = await registry.authorizeSessionQueryWorkspace(workspaceId);
      return new Set(snapshot.sessionIds);
    }
    const host = this.host();
    if (!host.listWorkspaces) {
      throw new SessionQueryError("SESSION_QUERY_WORKSPACE_AUTHORIZATION_UNAVAILABLE", "session-query workspace authorization is unavailable", { workspaceId });
    }
    const workspace = (await host.listWorkspaces()).find((entry) => {
      if (!entry || typeof entry !== "object") return false;
      const value = entry as { workspaceId?: unknown; id?: unknown };
      return value.workspaceId === workspaceId || value.id === workspaceId;
    }) as { sessionIds?: unknown } | undefined;
    if (!workspace) throw new SessionQueryError("SESSION_QUERY_WORKSPACE_NOT_FOUND", `workspace not found: ${workspaceId}`, { workspaceId });
    return new Set(Array.isArray(workspace.sessionIds) ? workspace.sessionIds.filter((id): id is string => typeof id === "string") : []);
  }

  private liveIds(): Set<string> {
    const agents = this.context.get("agents") as { list: () => SessionFacade[] } | undefined;
    return new Set(agents?.list().map((session) => session.id) ?? []);
  }

  private eventLogEvents(sessionId?: string): SessionQueryEventRecord[] {
    const eventLog = this.context.get("eventLog") as { list?: (query?: unknown) => Array<{ sequence: number; timestamp: string; type: string; sessionId?: string; payload?: unknown }> } | undefined;
    const rows = eventLog?.list?.(sessionId ? { sessionId } : {}) ?? [];
    return rows.filter((row) => !sessionId || row.sessionId === sessionId).map((row) => ({
      sessionId: row.sessionId ?? sessionId ?? "",
      seq: row.sequence,
      type: row.type,
      time: Date.parse(row.timestamp) || 0,
      surface: "current",
      text: queryText(row.payload),
      payload: row.payload,
    }));
  }

  private async ninsorAgentEvents(sessionId: string): Promise<SessionQueryEventRecord[]> {
    const entries = await this.host().readSessionEntries?.(sessionId);
    if (!entries) return [];
    const sequenceById = new Map<string, number>();
    const projected = entries.map((entry, index) => {
      const value = entry as {
        id?: unknown;
        parentId?: unknown;
        type?: unknown;
        timestamp?: unknown;
        message?: unknown;
        customType?: unknown;
        data?: unknown;
        name?: unknown;
        surfaceOp?: unknown;
        sourceEventSeqs?: unknown;
      };
      const payload = value.message ?? value.data ?? entry;
      const timestamp = typeof value.timestamp === "string" ? Date.parse(value.timestamp) : typeof value.timestamp === "number" ? value.timestamp : 0;
      const projectedType = value.customType === "plan/mode" || value.customType === "todo/write"
        ? value.customType
        : typeof value.type === "string" ? value.type : "unknown";
      const text = eventText({ type: projectedType, message: value.message, data: value.data, name: value.name, payload });
      if (value.surfaceOp !== undefined && !(value.surfaceOp === "append" || (value.surfaceOp && typeof value.surfaceOp === "object" && !Array.isArray(value.surfaceOp) && (value.surfaceOp as { op?: unknown }).op === "replace"))) {
        throw new SessionQueryError("SESSION_QUERY_INVALID_SURFACE", `event ${index} has an invalid surface operation`);
      }
      const surfaceOp = value.surfaceOp === "append" || (value.surfaceOp && typeof value.surfaceOp === "object" && (value.surfaceOp as { op?: unknown }).op === "replace")
        ? value.surfaceOp as SessionQueryEventRecord["surfaceOp"] : undefined;
      const sourceEventSeqs = Array.isArray(value.sourceEventSeqs)
        ? value.sourceEventSeqs.filter((seq): seq is number => Number.isSafeInteger(seq) && seq >= 0) : undefined;
      if (typeof value.id === "string") sequenceById.set(value.id, index);
      return {
        sessionId,
        seq: index,
        type: projectedType,
        time: timestamp || 0,
        surface: "current" as const,
        ...(surfaceOp ? { surfaceOp } : {}),
        ...(sourceEventSeqs ? { sourceEventSeqs } : {}),
        ...(typeof value.parentId === "string" && sequenceById.has(value.parentId) ? { parentSeq: sequenceById.get(value.parentId) } : {}),
        ...(typeof value.id === "string" ? { entryId: value.id } : {}),
        ...(text ? { text } : {}),
        payload,
      };
    });
    const hasNinsorBranchEntries = entries.some((entry) => {
      if (!entry || typeof entry !== "object") return false;
      const type = (entry as { type?: unknown }).type;
      return type === "message" || type === "compaction" || type === "branch_summary";
    });
    return hasNinsorBranchEntries
      ? projectNinsorBranchSurface(projected, entries as Array<{ id?: unknown; parentId?: unknown; type?: unknown; firstKeptEntryId?: unknown; fromId?: unknown }>)
      : projectSurfaceEvents(projected);
  }

  private async events(sessionId?: string): Promise<SessionQueryEventRecord[]> {
    if (sessionId && this.host().readSessionEntries) {
      try {
        const events = await this.ninsorAgentEvents(sessionId);
        if (events.length > 0) return events;
      } catch (error) {
        if (error instanceof SessionQueryError && (error.code === "SESSION_QUERY_INVALID_SURFACE" || error.code === "SESSION_QUERY_INVALID_LINEAGE")) throw error;
      }
    }
    return this.eventLogEvents(sessionId);
  }

  async listSessions(signal?: AbortSignal): Promise<SessionQuerySessionRecord[]> {
    if (signal?.aborted) throw new SessionQueryError("SESSION_QUERY_ABORTED", "session-query aborted");
    const persisted = await this.headers();
    const live = this.liveIds();
    const byId = new Map<string, SessionQuerySessionRecord>();
    for (const header of persisted) byId.set(header.id, { header: queryHeader(header), live: live.has(header.id), persisted: true });
    for (const id of live) {
      if (!byId.has(id)) byId.set(id, { header: { id }, live: true, persisted: false });
    }
    return [...byId.values()].sort((left, right) => (Date.parse(right.header.timestamp ?? "") || 0) - (Date.parse(left.header.timestamp ?? "") || 0));
  }

  async readSession(sessionId: string): Promise<{ session: SessionQueryHeader; events: SessionQueryEventRecord[] }> {
    if (typeof sessionId !== "string" || !sessionId.trim()) throw new SessionQueryError("SESSION_QUERY_INVALID_QUERY", "session-query sessionId must be text");
    const session = (await this.listSessions()).find((entry) => entry.header.id === sessionId);
    if (!session) throw new SessionQueryError("SESSION_QUERY_SESSION_NOT_FOUND", `session not found: ${sessionId}`, { sessionId });
    return { session: queryHeader(session.header), events: await this.events(sessionId) };
  }

  async listEvents(sessionId: string): Promise<SessionQueryEventRecord[]> {
    const result = await this.readSession(sessionId);
    return result.events;
  }

  async readSurface(sessionId: string): Promise<SessionQuerySurfaceSnapshot> {
    const result = await this.readSession(sessionId);
    return {
      session: result.session,
      capturedThroughSeq: result.events.at(-1)?.seq ?? null,
      events: result.events.filter((event) => event.surface === "current"),
    };
  }

  async traceEvent(request: { sessionId: string; seq: number }): Promise<SessionQueryEventTrace> {
    if (!request || typeof request.sessionId !== "string" || !request.sessionId.trim() || !Number.isSafeInteger(request.seq) || request.seq < 0) {
      throw new SessionQueryError("SESSION_QUERY_INVALID_QUERY", "session-query traceEvent requires a sessionId and non-negative seq");
    }
    const result = await this.readSession(request.sessionId);
    const target = result.events.find((event) => event.seq === request.seq);
    if (!target) throw new SessionQueryError("SESSION_QUERY_EVENT_NOT_FOUND", `session "${request.sessionId}" has no event at seq ${request.seq}`, { sessionId: request.sessionId, seq: request.seq });
    const replacedBy = new Map<number, number>();
    for (const event of result.events) for (const source of event.replacedEventSeqs ?? []) replacedBy.set(source, event.seq);
    const replacementChain: number[] = [];
    const seen = new Set<number>();
    let next = replacedBy.get(request.seq);
    while (next !== undefined) {
      if (seen.has(next)) throw new SessionQueryError("SESSION_QUERY_INVALID_SURFACE", `replacement cycle detected at ${next}`);
      seen.add(next);
      replacementChain.push(next);
      next = replacedBy.get(next);
    }
    return {
      session: result.session,
      target,
      ...(replacedBy.has(request.seq) ? { replacedBy: replacedBy.get(request.seq) } : {}),
      replacementChain,
      replacedEventSeqs: target.replacedEventSeqs ?? [],
      sourceEventSeqs: target.sourceEventSeqs ?? [],
      derivedEventSeqs: result.events.filter((event) => event.seq > request.seq && (event.sourceEventSeqs ?? []).includes(request.seq)).map((event) => event.seq),
    };
  }

  async filterSessions(filters: readonly SessionQueryFilter[] = []): Promise<SessionQuerySessionRecord[]> {
    validateFilters(filters, "session");
    const rows = await this.listSessions();
    return rows.filter((row) => filters.every((filter) => queryFilterSession(row, filter)));
  }

  async filterEvents(sessionId: string, filters: readonly SessionQueryFilter[] = []): Promise<SessionQueryEventRecord[]> {
    validateFilters(filters, "event");
    return (await this.listEvents(sessionId)).filter((event) => filters.every((filter) => queryFilterEvent(event, filter)));
  }

  async searchSessions(request: SessionQueryRequest): Promise<{ items: Array<SessionQuerySessionRecord & { bestMatch?: SessionQueryEventRecord }>; nextCursor?: string }> {
    validateRequest(request);
    const query = searchableText(request.query);
    const workspaceIds = await this.workspaceSessionIds(request.workspaceId);
    const allowed = (await this.filterSessions(request.sessionFilters ?? [])).filter((session) => workspaceIds === undefined || workspaceIds.has(session.header.id));
    const eventFilters = request.eventFilters ?? [];
    const matched = await Promise.all(allowed.map(async (session) => {
      const events = await this.events(session.header.id);
      const matchingEvents = events.filter((event) => eventFilters.every((filter) => queryFilterEvent(event, filter)) && (!query || searchableText(event.text).includes(query)));
      const headerText = searchableText(session.header);
      if (query && !matchingEvents.length && !headerText.includes(query)) return undefined;
      return { ...session, ...(matchingEvents[0] ? { bestMatch: matchingEvents[0] } : {}) };
    }));
    const filtered = matched.filter((value): value is SessionQuerySessionRecord & { bestMatch?: SessionQueryEventRecord } => Boolean(value));
    const limit = validateLimit(request.limit);
    const queryFingerprint = requestFingerprint(request);
    const corpusFingerprint = cursorFingerprint(filtered);
    const offset = queryCursor(request.cursor, queryFingerprint, corpusFingerprint);
    return { items: filtered.slice(offset, offset + limit), nextCursor: nextQueryCursor(offset + limit, filtered.length, queryFingerprint, corpusFingerprint) };
  }

  async readTitle(sessionId: string): Promise<{ session: SessionQueryHeader; title?: string }> {
    const session = await this.readSession(sessionId);
    const titleEvent = [...session.events].reverse().find((event) => event.type === "session/summary" || event.type === "session_info_changed");
    const title = titleEvent ? queryText(titleEvent.payload && typeof titleEvent.payload === "object" ? (titleEvent.payload as Record<string, unknown>).title ?? (titleEvent.payload as Record<string, unknown>).name : undefined).trim() : "";
    return { session: session.session, ...(title ? { title } : {}) };
  }

  async traceSession(sessionId: string): Promise<SessionQueryLineageTrace> {
    const rows = await this.listSessions();
    const target = rows.find((row) => row.header.id === sessionId);
    if (!target) throw new SessionQueryError("SESSION_QUERY_SESSION_NOT_FOUND", `session not found: ${sessionId}`, { sessionId });
    const ancestors: SessionQuerySessionRecord[] = [];
    const ancestrySeen = new Set<string>([sessionId]);
    let parent = target.header.parentSessionId;
    while (parent) {
      if (ancestrySeen.has(parent)) {
        throw new SessionQueryError("SESSION_QUERY_INVALID_LINEAGE", `session lineage contains a cycle at ${parent}`, { sessionId, parentSessionId: parent });
      }
      ancestrySeen.add(parent);
      const record = rows.find((row) => row.header.id === parent);
      if (!record) return { target, ancestors, descendants: buildLineageDescendants(rows, sessionId), complete: false, unresolvedParentId: parent };
      ancestors.push(record);
      parent = record.header.parentSessionId;
    }
    return { target, ancestors, descendants: buildLineageDescendants(rows, sessionId), complete: true, root: ancestors.at(-1) ?? target };
  }

  async searchEvents(request: SessionQueryRequest & { sessionId: string }): Promise<{ session: SessionQueryHeader; items: SessionQueryEventRecord[]; nextCursor?: string }> {
    validateRequest(request);
    const session = await this.readSession(request.sessionId);
    const workspaceIds = await this.workspaceSessionIds(request.workspaceId);
    if (workspaceIds !== undefined && !workspaceIds.has(request.sessionId)) {
      throw new SessionQueryError("SESSION_QUERY_SESSION_NOT_FOUND", `session is not in workspace: ${request.sessionId}`, { sessionId: request.sessionId, workspaceId: request.workspaceId });
    }
    const query = searchableText(request.query);
    const filters = request.eventFilters ?? [];
    const matched = session.events.filter((event) => filters.every((filter) => queryFilterEvent(event, filter)) && (!query || searchableText(event.text).includes(query)));
    const limit = validateLimit(request.limit);
    const queryFingerprint = requestFingerprint(request);
    const corpusFingerprint = cursorFingerprint(matched);
    const offset = queryCursor(request.cursor, queryFingerprint, corpusFingerprint);
    return { session: session.session, items: matched.slice(offset, offset + limit), nextCursor: nextQueryCursor(offset + limit, matched.length, queryFingerprint, corpusFingerprint) };
  }

  async readEvent(request: { sessionId: string; seq: number; before?: number; after?: number }): Promise<SessionQueryEventWindow> {
    if (typeof request?.sessionId !== "string" || !request.sessionId.trim()) {
      throw new SessionQueryError("SESSION_QUERY_INVALID_QUERY", "session-query sessionId must be text");
    }
    if (!Number.isSafeInteger(request.seq) || request.seq < 0) {
      throw new SessionQueryError("SESSION_QUERY_INVALID_QUERY", "session-query seq must be a non-negative integer");
    }
    const validateWindow = (name: "before" | "after", value: number | undefined): number => {
      if (value === undefined) return 0;
      if (!Number.isSafeInteger(value) || value < 0 || value > 50) {
        throw new SessionQueryError("SESSION_QUERY_INVALID_WINDOW", `${name} must be an integer between 0 and 50`, { name, value });
      }
      return value;
    };
    const before = validateWindow("before", request.before);
    const after = validateWindow("after", request.after);
    const result = await this.readSession(request.sessionId);
    const target = result.events[request.seq];
    if (!target || target.seq !== request.seq) {
      throw new SessionQueryError("SESSION_QUERY_EVENT_NOT_FOUND", `session "${request.sessionId}" has no event at seq ${request.seq}`, { sessionId: request.sessionId, seq: request.seq });
    }
    const startSeq = Math.max(0, request.seq - before);
    const endSeq = Math.min(result.events.length - 1, request.seq + after);
    return { session: result.session, target, events: result.events.slice(startSeq, endSeq + 1), startSeq, endSeq };
  }
}

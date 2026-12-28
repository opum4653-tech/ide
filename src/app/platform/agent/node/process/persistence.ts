/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import { AppService, type Context } from "@app/cordis";
import { DEEPSEEK_REPAIR_CUSTOM_TYPE, type AgentHostRuntime, type DeepSeekRepairMarker, type RuntimeContext } from "./processTypes";
import {
  DeepSeekHarnessSession,
  DeepSeekSessionPreparation,
  interruptedNinsorTurnClosers,
  pendingDeepSeekRepair,
  projectNinsorPersistenceEntries,
} from "../sessions/sessionModel";

export class DeepSeekPersistenceService extends AppService {
  static override provide = "sessionPersistence";
  static inject = ["eventLog"];
  private readonly context: RuntimeContext;
  private readonly locations = new Map<string, string>();
  private readonly preparations = new Map<string, DeepSeekSessionPreparation>();
  private readonly preparationInFlight = new Set<string>();
  private readonly revisions = new Map<string, number>();
  private readonly sourceRevisions = new Map<string, string>();
  private readonly appendQueues = new Map<string, Promise<void>>();

  constructor(ctx: Context) {
    super(ctx, "sessionPersistence");
    this.context = ctx as RuntimeContext;
  }

  listEvents(query?: unknown): unknown[] {
    return (this.context.get("eventLog") as { list?: (query?: unknown) => unknown[] } | undefined)?.list?.(query) ?? [];
  }

  private host(): AgentHostRuntime {
    const host = this.context.get("agentHost") as AgentHostRuntime | undefined;
    if (!host) throw new Error("dsh-session-persistence: Pi host is unavailable");
    return host;
  }

  private validateLogicalHeader(id: string, version: unknown): void {
    if (version === undefined || version === 0) return;
    throw Object.assign(new Error(`dsh-session-persistence: session "${id}" uses unsupported DeepSeek session format v${String(version)}; upgrade App to read it`), {
      code: "session-format-unsupported",
      sessionId: id,
      version,
    });
  }

  private validateLogicalEntries(id: string, entries: readonly unknown[]): void {
    for (const entry of entries) {
      if (!entry || typeof entry !== "object") continue;
      const value = entry as { customType?: unknown; data?: unknown };
      if (value.customType !== "deepseek/session-header" || !value.data || typeof value.data !== "object") continue;
      this.validateLogicalHeader(id, (value.data as { version?: unknown }).version);
    }
  }

  private async readSourceRevision(id: string, entries?: readonly unknown[]): Promise<string | undefined> {
    const revision = await this.host().readSessionRevision?.(id);
    if (revision) {
      this.sourceRevisions.set(id, revision.revision);
      return revision.revision;
    }
    if (entries) {
      const fallback = `entries:${entries.length}`;
      this.sourceRevisions.set(id, fallback);
      return fallback;
    }
    return this.sourceRevisions.get(id);
  }

  private async currentSnapshot(id: string): Promise<{ entries: unknown[]; sourceRevision?: string }> {
    const entries = await this.host().readSessionEntries?.(id) ?? [];
    return { entries, sourceRevision: await this.readSourceRevision(id, entries) };
  }

  private async appendRepairMarker(
    id: string,
    marker: DeepSeekRepairMarker,
    options: { expectedRevision?: number; expectedSourceRevision?: string; allowPreparation?: boolean } = {},
  ): Promise<void> {
    const host = this.host();
    const batch = [{ customType: DEEPSEEK_REPAIR_CUSTOM_TYPE, data: marker }];
    if (host.appendSessionEntries) {
      const result = await host.appendSessionEntries(id, batch, { ...options, allowPreparation: true });
      this.revisions.set(id, result.entryCount);
      this.sourceRevisions.set(id, result.sourceRevision);
      return;
    }
    if (!host.appendSessionEntry) throw new Error("dsh-session-persistence: Pi repair marker append is unavailable");
    await host.appendSessionEntry(id, DEEPSEEK_REPAIR_CUSTOM_TYPE, marker);
    const current = await this.currentSnapshot(id);
    this.revisions.set(id, current.entries.length);
  }

  private async header(id: string): Promise<Record<string, unknown>> {
    const value = await this.host().readSessionHeader?.(id);
    if (!value) throw new Error(`dsh-session-persistence: session is unavailable: ${id}`);
    return {
      version: 0,
      id,
      createdAt: typeof value.timestamp === "string" ? Date.parse(value.timestamp) || Date.now() : Date.now(),
      ...(value.cwd ? { cwd: value.cwd } : {}),
      ...(value.parentSessionId ? { parentSession: value.parentSessionId } : {}),
    };
  }

  private preparedSnapshot(id: string): { meta: Record<string, unknown>; events: unknown[] } | undefined {
    const preparation = this.preparations.get(id);
    if (!preparation) return undefined;
    const header = preparation.session.header;
    return { meta: { ...header }, events: preparation.session.events.map((event) => ({ ...event })) };
  }

  async list(): Promise<unknown[]> {
    const host = this.host() as AgentHostRuntime & { listSessionInfos?: () => Promise<Array<{ id: string; path?: string; cwd?: string; parentSessionId?: string; createdAt?: number; timestamp?: string; created?: string }>> };
    const rows = await host.listSessionInfos?.() ?? await host.listSessionHeaders?.() ?? [];
    return Promise.all(rows.map(async (row) => {
      const snapshot = await this.currentSnapshot(row.id);
      this.validateLogicalEntries(row.id, snapshot.entries);
      const sequence = snapshot.entries.length;
      this.revisions.set(row.id, sequence);
      return {
        header: {
          version: 0,
          id: row.id,
          createdAt: row.createdAt ?? (row.timestamp ? Date.parse(row.timestamp) : Date.now()),
          ...(row.cwd ? { cwd: row.cwd } : {}),
          ...(row.parentSessionId ? { parentSession: row.parentSessionId } : {}),
        },
        revision: {
          kind: "pi-jsonl",
          value: row.timestamp ?? row.created ?? String(row.createdAt ?? ""),
          sequence: this.revisions.get(row.id) ?? 0,
          ...(snapshot.sourceRevision ? { sourceRevision: snapshot.sourceRevision } : {}),
        },
        ...("path" in row && typeof row.path === "string" ? (this.locations.set(row.id, row.path), {}) : {}),
      };
    }));
  }

  locate(meta: { id: string }): { kind: "pi-jsonl"; path: string } | undefined {
    const path = this.locations.get(meta.id);
    return path ? { kind: "pi-jsonl", path } : undefined;
  }

  readonly supportsRawArtifacts = true;

  async readRaw(id: string): Promise<{ meta: Record<string, unknown>; filename: string; content: string } | undefined> {
    const raw = await this.host().readSessionRaw?.(id);
    if (!raw) return undefined;
    const firstLine = raw.content.split(/\r?\n/u, 1)[0] ?? "";
    let physicalHeader: unknown;
    try {
      physicalHeader = JSON.parse(firstLine);
    } catch (error) {
      throw Object.assign(new Error(`corrupt Pi session artifact "${raw.path}": invalid first line`), { code: "session-corrupt", path: raw.path, line: 1, cause: error });
    }
    if (!physicalHeader || typeof physicalHeader !== "object" || (physicalHeader as { type?: unknown }).type !== "session" || (physicalHeader as { id?: unknown }).id !== id) {
      throw Object.assign(new Error(`corrupt Pi session artifact "${raw.path}": requested id "${id}" does not match the first record`), { code: "session-corrupt", path: raw.path, line: 1 });
    }
    if (raw.header.id !== undefined && raw.header.id !== id) {
      throw Object.assign(new Error(`corrupt Pi session artifact "${raw.path}": requested id "${id}" does not match header id`), { code: "session-corrupt", path: raw.path, line: 1 });
    }
    const entries: unknown[] = [];
    const lines = raw.content.split(/\r?\n/u);
    for (let index = 1; index < lines.length; index += 1) {
      const line = lines[index];
      if (!line || line.trim() === "") continue;
      try {
        entries.push(JSON.parse(line) as unknown);
      } catch (error) {
        const lineNumber = index + 1;
        throw Object.assign(new Error(`corrupt Pi session artifact "${raw.path}": invalid JSON on line ${lineNumber}`), { code: "session-corrupt", path: raw.path, line: lineNumber, cause: error });
      }
    }
    this.validateLogicalEntries(id, entries);
    const header = raw.header;
    return {
      meta: {
        version: 0,
        id,
        createdAt: typeof header.timestamp === "string" ? Date.parse(header.timestamp) || Date.now() : Date.now(),
        ...(typeof header.cwd === "string" ? { cwd: header.cwd } : {}),
        ...(typeof header.parentSession === "string" ? { parentSession: header.parentSession } : {}),
      },
      filename: "session.jsonl",
      content: raw.content,
    };
  }

  async create(meta: { id: string; cwd?: string; parentSession?: string }): Promise<void> {
    const host = this.host();
    if (!host.createPersistedSession || (!host.appendSessionEntry && !host.appendSessionEntries)) throw new Error("dsh-session-persistence: Pi session creation is unavailable");
    const created = await host.createPersistedSession(meta);
    if (created.sessionFile) this.locations.set(meta.id, created.sessionFile);
    if (host.appendSessionEntries) {
      await host.appendSessionEntries(meta.id, [{ customType: "deepseek/session-header", data: { version: 0, ...meta, createdAt: Date.now() } }]);
    } else {
      await host.appendSessionEntry!(meta.id, "deepseek/session-header", { version: 0, ...meta, createdAt: Date.now() });
    }
    const snapshot = await this.currentSnapshot(meta.id);
    this.revisions.set(meta.id, snapshot.entries.length);
  }

  async append(id: string, events: readonly unknown[], options: { expectedRevision?: number; expectedSourceRevision?: string; allowPreparation?: boolean } = {}): Promise<{ revision: number; appended: number; sourceRevision?: string }> {
    const append = this.host().appendSessionEntry;
    const appendBatch = this.host().appendSessionEntries;
    if (!append && !appendBatch) throw new Error("dsh-session-persistence: Pi session append is unavailable");
    if (!options.allowPreparation && (this.preparationInFlight.has(id) || this.preparations.has(id))) {
      throw Object.assign(new Error(`dsh-session-persistence: session "${id}" has an active preparation`), { code: "preparation-conflict", sessionId: id });
    }
    const previous = this.appendQueues.get(id) ?? Promise.resolve();
    let resolveQueue!: () => void;
    const queue = new Promise<void>((resolve) => { resolveQueue = resolve; });
    const queued = previous.then(() => queue, () => queue);
    this.appendQueues.set(id, queued);
    await previous.catch(() => undefined);
    try {
      const snapshot = await this.currentSnapshot(id);
      const actualRevision = snapshot.entries.length;
      const actualSourceRevision = snapshot.sourceRevision;
      this.revisions.set(id, actualRevision);
      if (options.expectedSourceRevision !== undefined && options.expectedSourceRevision !== actualSourceRevision) {
        throw Object.assign(new Error(`dsh-session-persistence: source revision conflict for session "${id}"`), {
          code: "revision-conflict",
          expectedSourceRevision: options.expectedSourceRevision,
          actualSourceRevision,
          expectedRevision: options.expectedRevision,
          actualRevision,
        });
      }
      if (options.expectedRevision !== undefined && options.expectedRevision !== actualRevision) {
        throw Object.assign(new Error(`dsh-session-persistence: revision conflict for session "${id}" (expected ${options.expectedRevision}, actual ${actualRevision})`), {
          code: "revision-conflict",
          expectedRevision: options.expectedRevision,
          actualRevision,
        });
      }
      const appended = appendBatch
        ? await appendBatch(id, events.map((event) => ({ customType: "deepseek/session-event", data: event })), {
          expectedRevision: actualRevision,
          expectedSourceRevision: actualSourceRevision,
          allowPreparation: options.allowPreparation,
        })
        : { entryIds: [], sourceRevision: undefined, entryCount: actualRevision + events.length };
      if (!appendBatch) for (const event of events) await append!(id, "deepseek/session-event", event);
      const revision = appended.entryCount;
      this.revisions.set(id, revision);
      const afterSourceRevision = appended.sourceRevision ?? (await this.currentSnapshot(id)).sourceRevision;
      if (afterSourceRevision) this.sourceRevisions.set(id, afterSourceRevision);
      return { revision, appended: events.length, sourceRevision: afterSourceRevision };
    } finally {
      resolveQueue();
      if (this.appendQueues.get(id) === queued) this.appendQueues.delete(id);
    }
  }

  async load(id: string): Promise<{ meta: Record<string, unknown>; events: unknown[] }> {
    const prepared = this.preparedSnapshot(id);
    if (prepared) return prepared;
    if (!this.locations.has(id)) await this.list();
    for (;;) {
      const host = this.host();
      const snapshot = await this.currentSnapshot(id);
      const entries = snapshot.entries;
      this.validateLogicalEntries(id, entries);
      this.revisions.set(id, entries.length);
      const events = projectNinsorPersistenceEntries(entries);
      if (host.getSessionId?.() === id) return { meta: await this.header(id), events };
      const closers = interruptedNinsorTurnClosers(projectNinsorPersistenceEntries(entries));
      if (closers.length === 0) {
        const pending = pendingDeepSeekRepair(entries);
        if (pending) {
          await this.appendRepairMarker(id, { ...pending, operation: "commit", entryCount: entries.length, createdAt: Date.now() }, {
            expectedRevision: entries.length,
            expectedSourceRevision: snapshot.sourceRevision,
          });
          const committed = await this.currentSnapshot(id);
          this.revisions.set(id, committed.entries.length);
          return { meta: await this.header(id), events: projectNinsorPersistenceEntries(committed.entries) };
        }
        const current = await this.currentSnapshot(id);
        if (current.entries.length !== entries.length || current.sourceRevision !== snapshot.sourceRevision) continue;
        return { meta: await this.header(id), events };
      }
      if (host.getSessionId?.() === id) continue;
      const pending = pendingDeepSeekRepair(entries);
      const repairId = pending?.repairId ?? randomUUID();
      if (!pending) {
        await this.appendRepairMarker(id, {
          version: 1,
          operation: "begin",
          repairId,
          sourceRevision: snapshot.sourceRevision,
          entryCount: entries.length,
          createdAt: Date.now(),
        }, { expectedRevision: entries.length, expectedSourceRevision: snapshot.sourceRevision });
      }
      try {
        const afterBegin = await this.currentSnapshot(id);
        const remainingClosers = interruptedNinsorTurnClosers(projectNinsorPersistenceEntries(afterBegin.entries));
        if (remainingClosers.length > 0) {
          await this.append(id, remainingClosers, { expectedRevision: afterBegin.entries.length, expectedSourceRevision: afterBegin.sourceRevision, allowPreparation: true });
        }
        const afterClosers = await this.currentSnapshot(id);
        await this.appendRepairMarker(id, {
          version: 1,
          operation: "commit",
          repairId,
          sourceRevision: snapshot.sourceRevision,
          entryCount: afterClosers.entries.length,
          createdAt: Date.now(),
        }, { expectedRevision: afterClosers.entries.length, expectedSourceRevision: afterClosers.sourceRevision });
      } catch (error) {
        if (error && typeof error === "object" && (error as { code?: unknown }).code === "revision-conflict") continue;
        throw error;
      }
      const repaired = await this.currentSnapshot(id);
      this.revisions.set(id, repaired.entries.length);
      return { meta: await this.header(id), events: projectNinsorPersistenceEntries(repaired.entries) };
    }
  }

  async inspect(id: string): Promise<{ meta: Record<string, unknown>; events: unknown[] }> {
    const prepared = this.preparedSnapshot(id);
    if (prepared) return prepared;
    if (!this.locations.has(id)) await this.list();
    const snapshot = await this.currentSnapshot(id);
    this.validateLogicalEntries(id, snapshot.entries);
    this.revisions.set(id, snapshot.entries.length);
    return { meta: await this.header(id), events: projectNinsorPersistenceEntries(snapshot.entries) };
  }

  async readFrom(id: string, seq = 0): Promise<{ meta: Record<string, unknown>; events: unknown[] }> {
    if (!Number.isSafeInteger(seq) || seq < 0) throw new TypeError(`dsh-session-persistence: readFrom seq must be a non-negative safe integer, got ${String(seq)}`);
    if (!this.locations.has(id)) await this.list();
    const snapshot = await this.currentSnapshot(id);
    this.validateLogicalEntries(id, snapshot.entries);
    this.revisions.set(id, snapshot.entries.length);
    const events = projectNinsorPersistenceEntries(snapshot.entries);
    return { meta: await this.header(id), events: events.filter((event) => event.seq >= seq) };
  }

  async prepare(id: string, signal?: AbortSignal): Promise<DeepSeekSessionPreparation> {
    signal?.throwIfAborted();
    if (!id || typeof id !== "string") throw new TypeError("dsh-session-persistence: session id is required");
    if (this.preparations.has(id)) throw new Error(`dsh-session-persistence: session "${id}" is already prepared`);
    if (this.preparationInFlight.has(id)) {
      throw Object.assign(new Error(`dsh-session-persistence: session "${id}" is already being prepared`), { code: "preparation-conflict", sessionId: id });
    }
    const liveId = this.host().getSessionId?.();
    if (liveId === id) throw new Error(`dsh-session-persistence: cannot prepare live session "${id}"`);
    this.preparationInFlight.add(id);
    let reservation: Awaited<ReturnType<NonNullable<AgentHostRuntime["reservePreparation"]>>> | undefined;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let reservationTransferred = false;
    try {
      reservation = await this.host().reservePreparation?.(id);
      if (reservation?.renew) {
        let renewing = false;
        heartbeat = setInterval(() => {
          if (renewing) return;
          renewing = true;
          void Promise.resolve(reservation?.renew?.()).catch(() => undefined).finally(() => { renewing = false; });
        }, reservation.heartbeatMs ?? 40_000);
      }
      for (;;) {
        const loaded = await this.load(id);
        signal?.throwIfAborted();
        if (this.host().getSessionId?.() === id) throw new Error(`dsh-session-persistence: session "${id}" became live while preparing`);
        const loadedRevision = this.revisions.get(id) ?? loaded.events.length;
        const loadedSourceRevision = this.sourceRevisions.get(id);
        const current = await this.currentSnapshot(id);
        const currentRevision = current.entries.length;
        if (currentRevision !== loadedRevision || (loadedSourceRevision !== undefined && current.sourceRevision !== loadedSourceRevision)) {
          this.revisions.set(id, currentRevision);
          continue;
        }
        const events = loaded.events.map((event, index) => {
          if (!event || typeof event !== "object") throw new Error(`dsh-session-persistence: invalid event at index ${index}`);
          const value = event as Record<string, unknown>;
          return {
            ...value,
            seq: typeof value.seq === "number" ? value.seq : index,
            time: typeof value.time === "number" ? value.time : Date.now(),
            type: typeof value.type === "string" ? value.type : "deepseek/session-event",
          };
        });
        const session = DeepSeekHarnessSession.fromRestore(id, events, {
          version: typeof loaded.meta.version === "number" ? loaded.meta.version : 0,
          id,
          createdAt: typeof loaded.meta.createdAt === "number" ? loaded.meta.createdAt : Date.now(),
          ...(typeof loaded.meta.cwd === "string" ? { cwd: loaded.meta.cwd } : {}),
          ...(typeof loaded.meta.parentSession === "string" ? { parentSession: loaded.meta.parentSession } : {}),
        });
        let preparation!: DeepSeekSessionPreparation;
        preparation = DeepSeekSessionPreparation.create(session, {
          revision: this.revisions.get(id) ?? loaded.events.length,
          sourceRevision: this.sourceRevisions.get(id),
          release: () => {
            if (heartbeat) clearInterval(heartbeat);
            void reservation?.release();
            if (this.preparations.get(id) === preparation) this.preparations.delete(id);
          },
        });
        this.preparations.set(id, preparation);
        reservationTransferred = true;
        return preparation;
      }
    } finally {
      if (!reservationTransferred) {
        if (heartbeat) clearInterval(heartbeat);
        await Promise.resolve(reservation?.release()).catch(() => undefined);
      }
      this.preparationInFlight.delete(id);
    }
  }
}

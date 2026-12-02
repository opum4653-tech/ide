/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createMainLogger, withContext, type MainLogger } from "@ninide/logging-main";
import { type LogContext } from "@ninide/logging-shared";
import { BoundedEventQueue, boundEventPayload, type BoundedEvent, type EventDeliveryClass } from "@ninide/plugin-host";

export interface ContextEventSink {
  emit(event: string, ...args: unknown[]): unknown;
}

export type PiEventErrorHandler = (event: string, error: unknown) => void;

export interface SessionEventRecord {
  eventVersion?: 1;
   
  generation?: number;
  sequence: number;
  sessionSequence?: number;
  timestamp: string;
  type: string;
  sessionId?: string;
  payload: unknown;
}

export interface SessionEventLogQuery {
  sessionId?: string;
  sinceSequence?: number;
  limit?: number;
}

const defaultOnError: PiEventErrorHandler = (event, error) => {
  console.error(`[ninide] Cordis listener failed for ${event}`, error);
};

const DEFAULT_RING_LIMIT = 2000;

let bridgeLogger: MainLogger | null = null;
function getBridgeLogger(): MainLogger {
  if (bridgeLogger) return bridgeLogger;
  bridgeLogger = createMainLogger({
    serviceName: "ninide-pi-event-bridge",
    baseContext: { scope: "pi-event-bridge" },
  });
  return bridgeLogger;
}

function bridgeContext(event: string, traceId?: string): LogContext {
  const ctx: LogContext = { scope: "pi-event-bridge", eventName: event };
  if (traceId !== undefined) ctx.traceId = traceId;
  return ctx;
}

function attachTraceIdToEventArg(args: readonly unknown[], traceId: string): readonly unknown[] {
  const lastIndex = args.length - 1;
  if (lastIndex < 0) return args;
  const last = args[lastIndex];
  if (!last || typeof last !== "object" || Array.isArray(last)) return args;
  const next = args.slice();
  next[lastIndex] = { ...(last as Record<string, unknown>), traceId };
  return next;
}

export function emitContextEvent(
  context: ContextEventSink | null | undefined,
  event: string,
  args: readonly unknown[],
  traceId?: string,
  onError: PiEventErrorHandler = defaultOnError,
): void {
  if (!context) return;
  const logger = getBridgeLogger();
  const finalArgs = traceId === undefined ? args : attachTraceIdToEventArg(args, traceId);
  try {
    context.emit(event, ...finalArgs);
    withContext(logger, bridgeContext(event, traceId)).debug(
      { msg: "bridge.emit.ok", argCount: finalArgs.length },
      `emitted ${event}`,
    );
  } catch (error) {
    withContext(logger, bridgeContext(event, traceId)).error(
      { msg: "bridge.emit.failed" },
      `emit failed for ${event}`,
    );
    onError(event, error);
  }
}

export function emitPiSessionEvent(
  context: ContextEventSink | null | undefined,
  session: unknown,
  event: { type: string; [key: string]: unknown },
  traceId?: string,
  onError: PiEventErrorHandler = defaultOnError,
): void {
  emitContextEvent(context, "session/event", [session, event], traceId, onError);
  emitContextEvent(context, `pi/${event.type}`, [event], traceId, onError);
}

export class PiSessionEventBridge {
  private readonly maxEntries: number;
  private readonly entries: SessionEventRecord[] = [];
  private readonly pendingProgress = new BoundedEventQueue({
    capacity: 512,
    coalesceKey: (event) => event.delivery === "progress" ? `${event.taskId ?? ""}:${event.kind}` : undefined,
  });
  private nextSequence = 0;
  private currentGeneration = 0;

  constructor(options: { maxEntries?: number } = {}) {
    this.maxEntries = Math.max(1, Math.floor(options.maxEntries ?? DEFAULT_RING_LIMIT));
  }

  appendFromSession(event: { type: string; [key: string]: unknown }): SessionEventRecord {
    const sequence = this.allocateSequence();
    const bounded = boundEventPayload(event).value;
    const safeEvent = bounded && typeof bounded === "object" && !Array.isArray(bounded)
      ? bounded as { type: string; [key: string]: unknown }
      : { type: event.type };
    const sessionId = typeof safeEvent.sessionId === "string" ? safeEvent.sessionId : undefined;
    const record: SessionEventRecord = {
      eventVersion: 1,
      generation: this.currentGeneration,
      sequence,
      timestamp: new Date().toISOString(),
      type: safeEvent.type,
      ...(sessionId ? { sessionId } : {}),
      payload: safeEvent,
    };

    if (event.type === "tool_execution_update") {
      this.pendingProgress.enqueue({
        id: `${sequence}`,
        kind: event.type,
        delivery: "progress" satisfies EventDeliveryClass,
        ...(sessionId ? { taskId: sessionId } : {}),
        sequence,
        payload: record,
      } satisfies BoundedEvent);
    } else {
      this.pushBounded(record);
    }
    return record;
  }

  private flushPendingProgress(): void {
    for (const queued of this.pendingProgress.drain()) {
      this.pushBounded(queued.payload as SessionEventRecord);
    }
  }

  append(record: SessionEventRecord): void {
    if (record.generation !== undefined && record.generation < this.currentGeneration) return;
    const payload = boundEventPayload(record.payload).value;
    this.pushBounded({ ...record, payload });
    this.nextSequence = Math.max(this.nextSequence, record.sequence);
  }

  advanceGeneration(): number {
    if (this.currentGeneration === Number.MAX_SAFE_INTEGER) {
      throw new RangeError("event bridge generation exhausted");
    }
    this.currentGeneration += 1;
    return this.currentGeneration;
  }

  generation(): number {
    return this.currentGeneration;
  }

  snapshot(query: SessionEventLogQuery = {}): SessionEventRecord[] {
    this.flushPendingProgress();
    const limit = query.limit === undefined
      ? this.maxEntries
      : Math.max(1, Math.min(this.maxEntries, Math.floor(query.limit)));
    return this.entries
      .filter((entry) => entry.generation === undefined || entry.generation >= this.currentGeneration)
      .filter((entry) => query.sessionId === undefined || entry.sessionId === query.sessionId)
      .filter((entry) => query.sinceSequence === undefined || entry.sequence > query.sinceSequence)
      .slice(-limit)
      .map((entry) => ({ ...entry }));
  }

  describeCursor(query: SessionEventLogQuery = {}): {
    earliestSequence: number;
    latestSequence: number;
    generation: number;
    available: number;
  } {
    this.flushPendingProgress();
    const filtered = this.entries
      .filter((entry) => entry.generation === undefined || entry.generation >= this.currentGeneration)
      .filter((entry) => query.sessionId === undefined || entry.sessionId === query.sessionId);
    if (filtered.length === 0) {
      return {
        earliestSequence: 0,
        latestSequence: this.nextSequence,
        generation: this.currentGeneration,
        available: 0,
      };
    }
    const earliest = filtered[0].sequence;
    const latest = filtered[filtered.length - 1].sequence;
    return {
      earliestSequence: earliest,
      latestSequence: latest,
      generation: this.currentGeneration,
      available: filtered.length,
    };
  }

  lastSequence(): number {
    return this.nextSequence;
  }

  async load(): Promise<SessionEventRecord[]> {
    return [];
  }

  async flush(): Promise<void> {
     
  }

  clear(): void {
    this.entries.length = 0;
    this.pendingProgress.drain();
    this.nextSequence = 0;
  }

  private allocateSequence(): number {
    this.nextSequence += 1;
    return this.nextSequence;
  }

  private pushBounded(record: SessionEventRecord): void {
    this.entries.push(record);
    if (this.entries.length > this.maxEntries) {
      this.entries.splice(0, this.entries.length - this.maxEntries);
    }
  }
}

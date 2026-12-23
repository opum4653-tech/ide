/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import { getBrainStorage } from "../../../../brain/src/runtimeStore";
import { SignalLane } from "../../../../brain/src/signals/signalLane";
import { scrubSecretsFromText } from "../../guard/security/secretScrubber";
import { getManagedTerminal, killManagedTerminal, spawnManagedTerminal } from "../pty/ptyStore";

export type MonitorStatus =
  | "running"
  | "completed"
  | "failed"
  | "stopped"
  | "timed_out"
  | "max_events";

export interface MonitorEvent {
  seq: number;
  line: string;
  at: number;
}

export interface MonitorSnapshot {
  id: string;
  label: string;
  command: string;
  cwd: string;
  sessionId: string;
  pid?: number;
  pattern?: string;
  matchMode?: "text" | "regex";
  status: MonitorStatus;
  reason?: string;
  exitCode?: number | null;
  startedAt: number;
  updatedAt: number;
  endedAt?: number;
  totalEvents: number;
  droppedEvents: number;
  deliveredSeq: number;
  events: MonitorEvent[];
}

export interface MonitorStartOptions {
  command: string;
  cwd: string;
  sessionId: string;
  label?: string;
  pattern?: string;
  regex?: boolean;
  maxEvents?: number;
  maxDurationMs?: number;
  idleTimeoutMs?: number;
  pollIntervalMs?: number;
  signal?: AbortSignal;
}

interface MonitorProcess {
  id: string;
  pid?: number;
  exited: boolean;
  exitCode: number | null;
  buffer: string;
  kill: () => void;
}

export interface MonitorEngineHooks {
  spawn?: (opts: { cwd: string; command: string; title: string }) => MonitorProcess;
  get?: (id: string) => MonitorProcess | undefined;
  kill?: (id: string) => boolean;
  deliver?: (sessionId: string, snapshot: MonitorSnapshot, lines: string[]) => void | Promise<void>;
}

interface MonitorRecord extends MonitorSnapshot {
  processId: string;
  bufferCursor: number;
  lineBuffer: string;
  lastOutputAt: number;
  timer?: ReturnType<typeof setInterval>;
  abortCleanup?: () => void;
  matcher: (line: string) => boolean;
  maxEvents: number;
  maxDurationMs: number;
  idleTimeoutMs: number;
  pollIntervalMs: number;
}

const MAX_EVENT_CHARS = 2000;
const MAX_PATTERN_CHARS = 500;
const MAX_PENDING_LINE_CHARS = 8000;
const MAX_LIVE_RECORDS = 100;

const records = new Map<string, MonitorRecord>();
let hooksOverride: MonitorEngineHooks | null = null;

export function __setMonitorTestingHooksForTest(hooks: MonitorEngineHooks | null): void {
  hooksOverride = hooks;
  if (!hooks) {
    disposeAllMonitors();
  }
}

function defaultSpawn(opts: { cwd: string; command: string; title: string }): MonitorProcess {
  const entry = spawnManagedTerminal({
    cwd: opts.cwd,
    shell: opts.command,
    title: opts.title,
    usePty: false,
    shellExecute: true,
  });
  return entry;
}

function defaultKill(id: string): boolean {
  return killManagedTerminal(id);
}

async function defaultDeliver(sessionId: string, snapshot: MonitorSnapshot, lines: string[]): Promise<void> {
  const bundle = await getBrainStorage();
  const lane = new SignalLane(bundle.signals);
  const body = lines.join("\n").slice(0, 2000);
  await lane.sendSignal({
    threadId: sessionId,
    category: "reactive",
    transient: true,
    tagName: "monitorEvent",
    contents: `Monitor ${snapshot.id} (${snapshot.label}) matched ${lines.length} new event line(s):\n${body}`,
    metadata: { monitorId: snapshot.id, count: lines.length },
  });
}

function buildMatcher(pattern: string | undefined, regex: boolean): (line: string) => boolean {
  if (!pattern) return (line) => line.trim().length > 0;
  if (pattern.length > MAX_PATTERN_CHARS) {
    throw new Error(`Monitor pattern is too long (max ${MAX_PATTERN_CHARS} chars).`);
  }
  if (regex) {
    let compiled: RegExp;
    try {
      compiled = new RegExp(pattern);
    } catch (err) {
      throw new Error(`Invalid monitor regex pattern: ${err instanceof Error ? err.message : String(err)}`);
    }
    return (line) => compiled.test(line);
  }
  const needle = pattern.toLowerCase();
  return (line) => line.toLowerCase().includes(needle);
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function publicSnapshot(record: MonitorRecord): MonitorSnapshot {
  return {
    id: record.id,
    label: record.label,
    command: record.command,
    cwd: record.cwd,
    sessionId: record.sessionId,
    pid: record.pid,
    pattern: record.pattern,
    matchMode: record.matchMode,
    status: record.status,
    reason: record.reason,
    exitCode: record.exitCode,
    startedAt: record.startedAt,
    updatedAt: record.updatedAt,
    endedAt: record.endedAt,
    totalEvents: record.totalEvents,
    droppedEvents: record.droppedEvents,
    deliveredSeq: record.deliveredSeq,
    events: record.events.map((e) => ({ ...e })),
  };
}

function sanitizeLine(line: string): string {
  const trimmed = line.trim();
  const scrubbed = scrubSecretsFromText(trimmed).text;
  return scrubbed.length > MAX_EVENT_CHARS ? `${scrubbed.slice(0, MAX_EVENT_CHARS)}... [truncated]` : scrubbed;
}

function evictOldRecords(): void {
  if (records.size <= MAX_LIVE_RECORDS) return;
  for (const [id, record] of records) {
    if (records.size <= MAX_LIVE_RECORDS) break;
    if (record.status !== "running") records.delete(id);
  }
}

function finalize(record: MonitorRecord, status: MonitorStatus, reason?: string): void {
  if (record.status !== "running") return;
  record.status = status;
  record.reason = reason;
  record.endedAt = Date.now();
  record.updatedAt = record.endedAt;
  if (record.timer) {
    clearInterval(record.timer);
    record.timer = undefined;
  }
  record.abortCleanup?.();
  record.abortCleanup = undefined;
  if (status !== "completed" && status !== "failed") {
    try {
      const kill = hooksOverride?.kill ?? defaultKill;
      kill(record.processId);
    } catch {
      // Process may have already exited
    }
  }
  evictOldRecords();
}

function handleLines(record: MonitorRecord, lines: string[]): void {
  const matched: string[] = [];
  for (const rawLine of lines) {
    if (!rawLine || !record.matcher(rawLine)) continue;
    const line = sanitizeLine(rawLine);
    if (!line) continue;
    record.totalEvents += 1;
    record.events.push({ seq: record.totalEvents, line, at: Date.now() });
    matched.push(line);
    if (record.totalEvents >= record.maxEvents) {
      finalize(record, "max_events", `Reached maxEvents=${record.maxEvents}.`);
      break;
    }
  }
  if (matched.length > 0) {
    record.updatedAt = Date.now();
    const deliver = hooksOverride?.deliver ?? defaultDeliver;
    void Promise.resolve()
      .then(() => deliver(record.sessionId, publicSnapshot(record), matched))
      .catch(() => undefined);
  }
}

function consumeChunk(record: MonitorRecord, chunk: string): string[] {
  const combined = record.lineBuffer + chunk;
  const parts = combined.split(/\r?\n/);
  record.lineBuffer = parts.pop() ?? "";
  if (record.lineBuffer.length > MAX_PENDING_LINE_CHARS) {
    record.lineBuffer = record.lineBuffer.slice(-MAX_PENDING_LINE_CHARS);
  }
  return parts;
}

function tick(record: MonitorRecord): void {
  if (record.status !== "running") return;
  const get = hooksOverride?.get ?? getManagedTerminal;
  const entry = get(record.processId) as MonitorProcess | undefined;
  if (!entry) {
    finalize(record, "failed", "Background process is no longer available.");
    return;
  }
  record.exitCode = entry.exitCode;
  const buf = entry.buffer ?? "";
  let chunk = "";
  if (buf.length >= record.bufferCursor) {
    chunk = buf.slice(record.bufferCursor);
  } else {
    // Buffer overflowed and dropped old output from the front; scan current buffer.
    chunk = buf;
  }
  record.bufferCursor = buf.length;
  record.updatedAt = Date.now();

  if (chunk.length > 0) {
    record.lastOutputAt = Date.now();
    const lines = consumeChunk(record, chunk);
    if (lines.length > 0) handleLines(record, lines);
    if (record.status !== "running") return;
  }

  if (entry.exited) {
    const tail = record.lineBuffer.trim();
    record.lineBuffer = "";
    if (tail) {
      const lines = tail.split(/\r?\n/);
      handleLines(record, lines);
      if (record.status !== "running") return;
    }
    const code = entry.exitCode;
    if (code !== null && code !== undefined && code !== 0) {
      finalize(record, "failed", `Process exited with code ${code}.`);
    } else {
      finalize(record, "completed");
    }
    return;
  }

  const now = Date.now();
  if (now - record.lastOutputAt >= record.idleTimeoutMs) {
    finalize(record, "timed_out", `No output for ${record.idleTimeoutMs}ms.`);
    return;
  }
  if (now - record.startedAt >= record.maxDurationMs) {
    finalize(record, "timed_out", `Reached maxDurationMs=${record.maxDurationMs}.`);
  }
}

export function startMonitor(options: MonitorStartOptions): MonitorSnapshot {
  const command = String(options.command ?? "").trim();
  if (!command) throw new Error("Monitor command cannot be empty.");
  const matcher = buildMatcher(
    typeof options.pattern === "string" && options.pattern ? options.pattern : undefined,
    Boolean(options.regex),
  );
  const spawn = hooksOverride?.spawn ?? defaultSpawn;
  const title = (options.label || command).slice(0, 60);
  const proc = spawn({ cwd: options.cwd, command, title });
  const id = `mon-${randomUUID().slice(0, 8)}`;
  const now = Date.now();
  const record: MonitorRecord = {
    id,
    label: options.label?.trim() || command.slice(0, 60),
    command,
    cwd: options.cwd,
    sessionId: options.sessionId || "default",
    pid: proc.pid,
    pattern: options.pattern || undefined,
    matchMode: options.pattern ? (options.regex ? "regex" : "text") : undefined,
    status: "running",
    startedAt: now,
    updatedAt: now,
    totalEvents: 0,
    droppedEvents: 0,
    deliveredSeq: 0,
    events: [],
    processId: proc.id,
    bufferCursor: 0,
    lineBuffer: "",
    lastOutputAt: now,
    matcher,
    maxEvents: clampInt(options.maxEvents, 50, 1, 200),
    maxDurationMs: clampInt(options.maxDurationMs, 300_000, 1_000, 3_600_000),
    idleTimeoutMs: clampInt(options.idleTimeoutMs, 60_000, 500, 3_600_000),
    pollIntervalMs: clampInt(options.pollIntervalMs, 250, 50, 5_000),
  };
  records.set(id, record);
  if (options.signal) {
    const onAbort = () => finalize(record, "stopped", "Monitor aborted.");
    if (options.signal.aborted) {
      finalize(record, "stopped", "Monitor aborted.");
    } else {
      options.signal.addEventListener("abort", onAbort, { once: true });
      record.abortCleanup = () => options.signal?.removeEventListener("abort", onAbort);
    }
  }
  if (record.status === "running") {
    record.timer = setInterval(() => tick(record), record.pollIntervalMs);
    record.timer.unref?.();
  }
  return publicSnapshot(record);
}

export function readMonitorEvents(
  id: string,
  afterSeq?: number,
): { monitor: MonitorSnapshot; events: MonitorEvent[] } | null {
  const record = records.get(id);
  if (!record) return null;
  const from = typeof afterSeq === "number" && Number.isFinite(afterSeq) ? afterSeq : record.deliveredSeq;
  const events = record.events.filter((e) => e.seq > from).map((e) => ({ ...e }));
  if (typeof afterSeq !== "number") {
    record.deliveredSeq = Math.max(record.deliveredSeq, record.totalEvents);
  }
  return { monitor: publicSnapshot(record), events };
}

export function stopMonitor(id: string, reason = "Stopped by request."): MonitorSnapshot | null {
  const record = records.get(id);
  if (!record) return null;
  finalize(record, "stopped", reason);
  return publicSnapshot(record);
}

export function listMonitors(sessionId?: string): MonitorSnapshot[] {
  const all = [...records.values()].map(publicSnapshot);
  if (!sessionId || sessionId === "default") return all;
  return all.filter((m) => m.sessionId === sessionId || m.sessionId === "default");
}

export function stopSessionMonitors(sessionId: string, reason = "Turn ended."): number {
  let stopped = 0;
  for (const record of records.values()) {
    if (record.status !== "running") continue;
    if (record.sessionId !== sessionId && record.sessionId !== "default") continue;
    finalize(record, "stopped", reason);
    stopped += 1;
  }
  return stopped;
}

export function disposeAllMonitors(reason = "Disposed."): void {
  for (const record of records.values()) {
    finalize(record, "stopped", reason);
  }
  records.clear();
}

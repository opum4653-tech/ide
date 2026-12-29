/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { redactText } from "@app/loggingShared";
import { createRequire } from "node:module";
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readSync,
  renameSync,
  statSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { appendFile, mkdir, rename, stat, truncate } from "node:fs/promises";
import { join } from "node:path";
import { RunOnceScheduler, Sequencer } from "../../../base/common/async.js";

const nodeRequire = createRequire(import.meta.url);

export type DiagnosticCategory =
  | "main"
  | "renderer"
  | "agent"
  | "tool"
  | "ipc"
  | "freeze"
  | "crash"
  | "browser";

export type DiagnosticLevel = "debug" | "info" | "warn" | "error" | "fatal";

export interface DiagnosticRecord {
  ts: string;
  level: DiagnosticLevel;
  category: DiagnosticCategory;
  message: string;
  sessionId?: string;
  traceId?: string;
  activeTool?: string;
  durationMs?: number;
  stack?: string;
  meta?: Record<string, unknown>;
}

export interface ActiveDiagnosticSpan {
  id: string;
  name: string;
  startedAt: number;
  sessionId?: string;
  traceId?: string;
  parentSpanId?: string;
  detail?: string;
}

/**
 * A finished span retained in a bounded, in-memory ring buffer. Unlike breadcrumbs
 * there is no disk write per span: this exists so profiling/trace tooling can read
 * per-phase durations without turning every fast span into a log line.
 */
export interface CompletedDiagnosticSpan {
  spanId: string;
  name: string;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  sessionId?: string;
  traceId?: string;
  parentSpanId?: string;
  error?: string;
}

const MAX_BREADCRUMBS = 150;
const MAX_COMPLETED_SPANS = 1000;
const MAX_LOG_BYTES = 8 * 1024 * 1024;
const MAX_ROTATED_FILES = 4;

const breadcrumbs: DiagnosticRecord[] = [];
const activeSpans = new Map<string, ActiveDiagnosticSpan>();
const completedSpans: CompletedDiagnosticSpan[] = [];
let spanSeq = 0;
let resolvedLogsDir: string | null = null;
let pendingLines: string[] = [];
const flushSequencer = new Sequencer();
const flushScheduler = new RunOnceScheduler(() => {
  void flushFlightRecorderAsync();
}, 150);

const SECRET_PATTERNS: ReadonlyArray<{ label: string; re: RegExp }> = [
  { label: "OPENAI_KEY", re: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{24,}\b/g },
  { label: "ANTHROPIC_KEY", re: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g },
  { label: "GITHUB_TOKEN", re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{25,}\b/g },
  { label: "AWS_ACCESS_KEY", re: /\bAKIA[0-9A-Z]{16}\b/g },
  { label: "GOOGLE_API_KEY", re: /\bAIza[0-9A-Za-z\-_]{30,}\b/g },
  { label: "BEARER_JWT", re: /\bBearer\s+eyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\b/gi },
  { label: "PRIVATE_KEY", re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g },
];

export function scrubDiagnosticText(input: string): string {
  let out = redactText(input);
  for (const { label, re } of SECRET_PATTERNS) {
    re.lastIndex = 0;
    out = out.replace(re, `[REDACTED:${label}]`);
  }
  return out;
}

export function configureFlightRecorderLogsDir(dir: string | null): void {
  resolvedLogsDir = dir ? dir.trim() || null : null;
}

export function getFlightRecorderLogsDir(): string | null {
  if (resolvedLogsDir) return resolvedLogsDir;
  try {
    const electron = nodeRequire("electron") as { app?: { isReady?: () => boolean; getPath?: (name: string) => string } };
    if (electron?.app?.getPath) {
      const dir = electron.app.getPath("logs");
      if (dir) return dir;
    }
  } catch {
    // Non-Electron test environment without configured logs dir
  }
  return null;
}

export function getDiagnosticsLogPath(): string | null {
  const dir = getFlightRecorderLogsDir();
  return dir ? join(dir, "diagnostics.log") : null;
}

function rotateIfNeeded(logPath: string): void {
  try {
    if (!existsSync(logPath)) return;
    if (statSync(logPath).size < MAX_LOG_BYTES) return;
    for (let idx = MAX_ROTATED_FILES - 1; idx >= 1; idx -= 1) {
      const src = `${logPath}.${idx}`;
      const dst = `${logPath}.${idx + 1}`;
      if (existsSync(src)) {
        try {
          renameSync(src, dst);
        } catch {
          // ignore lock failure during rotation
        }
      }
    }
    try {
      renameSync(logPath, `${logPath}.1`);
    } catch {
      truncateSync(logPath, 0);
    }
  } catch {
    // ignore stat/rotation errors
  }
}

function formatLine(rec: DiagnosticRecord): string {
  const tags: string[] = [
    rec.ts,
    `[${rec.level.toUpperCase()}]`,
    `[${rec.category}]`,
    scrubDiagnosticText(rec.message),
  ];
  if (rec.durationMs !== undefined) tags.push(`duration=${Math.round(rec.durationMs)}ms`);
  if (rec.sessionId) tags.push(`session=${rec.sessionId.slice(0, 12)}`);
  if (rec.traceId) tags.push(`trace=${rec.traceId.slice(0, 12)}`);
  if (rec.activeTool) tags.push(`tool=${rec.activeTool}`);
  if (rec.meta && Object.keys(rec.meta).length > 0) {
    try {
      tags.push(`meta=${scrubDiagnosticText(JSON.stringify(rec.meta)).slice(0, 600)}`);
    } catch {
      // ignore unserializable metadata
    }
  }
  const stackLine = rec.stack ? `\n  ${scrubDiagnosticText(rec.stack).replace(/\r?\n/g, "\n  ")}` : "";
  return `${tags.join(" | ")}${stackLine}\n`;
}

async function rotateIfNeededAsync(logPath: string): Promise<void> {
  try {
    const info = await stat(logPath).catch(() => null);
    if (!info || info.size < MAX_LOG_BYTES) return;
    for (let idx = MAX_ROTATED_FILES - 1; idx >= 1; idx -= 1) {
      const src = `${logPath}.${idx}`;
      const dst = `${logPath}.${idx + 1}`;
      try {
        await rename(src, dst);
      } catch {
        // ignore missing or locked rotated file
      }
    }
    try {
      await rename(logPath, `${logPath}.1`);
    } catch {
      await truncate(logPath, 0);
    }
  } catch {
    // ignore stat/rotation errors
  }
}

export async function flushFlightRecorderAsync(): Promise<void> {
  flushScheduler.cancel();
  if (pendingLines.length === 0) return;
  const logPath = getDiagnosticsLogPath();
  if (!logPath) {
    pendingLines = [];
    return;
  }
  const chunk = pendingLines.join("");
  pendingLines = [];
  const dir = getFlightRecorderLogsDir();
  await flushSequencer.queue(async () => {
    try {
      if (dir) await mkdir(dir, { recursive: true });
      await rotateIfNeededAsync(logPath);
      await appendFile(logPath, chunk, "utf8");
    } catch {
      // never throw from logging sink
    }
  });
}

export function flushFlightRecorderSync(): void {
  flushScheduler.cancel();
  if (pendingLines.length === 0) return;
  const logPath = getDiagnosticsLogPath();
  if (!logPath) {
    pendingLines = [];
    return;
  }
  const chunk = pendingLines.join("");
  pendingLines = [];
  try {
    const dir = getFlightRecorderLogsDir();
    if (dir && !existsSync(dir)) mkdirSync(dir, { recursive: true });
    rotateIfNeeded(logPath);
    appendFileSync(logPath, chunk, "utf8");
  } catch {
    // never throw from logging sink
  }
}

function scheduleFlush(): void {
  if (!flushScheduler.isScheduled()) {
    flushScheduler.schedule();
  }
}

export function recordDiagnostic(
  entry: Omit<DiagnosticRecord, "ts"> & { ts?: string; immediate?: boolean },
): DiagnosticRecord {
  const rec: DiagnosticRecord = {
    ts: entry.ts ?? new Date().toISOString(),
    level: entry.level,
    category: entry.category,
    message: scrubDiagnosticText(entry.message).slice(0, 1200),
    ...(entry.sessionId ? { sessionId: entry.sessionId } : {}),
    ...(entry.traceId ? { traceId: entry.traceId } : {}),
    ...(entry.activeTool ? { activeTool: entry.activeTool } : {}),
    ...(entry.durationMs !== undefined ? { durationMs: entry.durationMs } : {}),
    ...(entry.stack ? { stack: scrubDiagnosticText(entry.stack).slice(0, 3500) } : {}),
    ...(entry.meta ? { meta: entry.meta } : {}),
  };

  breadcrumbs.push(rec);
  if (breadcrumbs.length > MAX_BREADCRUMBS) {
    breadcrumbs.splice(0, breadcrumbs.length - MAX_BREADCRUMBS);
  }

  pendingLines.push(formatLine(rec));
  if (entry.immediate || entry.level === "fatal") {
    flushFlightRecorderSync();
  } else if (entry.level === "error" || pendingLines.length >= 25) {
    void flushFlightRecorderAsync();
  } else {
    scheduleFlush();
  }
  return rec;
}

export function beginDiagnosticSpan(
  name: string,
  opts?: { sessionId?: string; traceId?: string; parentSpanId?: string; detail?: string },
): string {
  spanSeq += 1;
  const id = `span-${spanSeq}`;
  activeSpans.set(id, {
    id,
    name,
    startedAt: Date.now(),
    ...(opts?.sessionId ? { sessionId: opts.sessionId } : {}),
    ...(opts?.traceId ? { traceId: opts.traceId } : {}),
    ...(opts?.parentSpanId ? { parentSpanId: opts.parentSpanId } : {}),
    ...(opts?.detail ? { detail: scrubDiagnosticText(opts.detail).slice(0, 240) } : {}),
  });
  return id;
}

function recordCompletedSpan(span: ActiveDiagnosticSpan, durationMs: number, error?: string): void {
  completedSpans.push({
    spanId: span.id,
    name: span.name,
    startedAt: span.startedAt,
    endedAt: span.startedAt + durationMs,
    durationMs,
    ...(span.sessionId ? { sessionId: span.sessionId } : {}),
    ...(span.traceId ? { traceId: span.traceId } : {}),
    ...(span.parentSpanId ? { parentSpanId: span.parentSpanId } : {}),
    ...(error ? { error } : {}),
  });
  if (completedSpans.length > MAX_COMPLETED_SPANS) {
    completedSpans.splice(0, completedSpans.length - MAX_COMPLETED_SPANS);
  }
}

export function endDiagnosticSpan(id: string, opts?: { error?: unknown; warnThresholdMs?: number; category?: DiagnosticCategory }): void {
  const span = activeSpans.get(id);
  if (!span) return;
  activeSpans.delete(id);
  const durationMs = Date.now() - span.startedAt;
  if (opts?.error !== undefined) {
    const errMsg = opts.error instanceof Error ? opts.error.message : String(opts.error);
    const errStack = opts.error instanceof Error ? opts.error.stack : undefined;
    recordCompletedSpan(span, durationMs, errMsg);
    recordDiagnostic({
      level: "error",
      category: opts.category ?? "main",
      message: `Span '${span.name}' failed: ${errMsg}`,
      durationMs,
      sessionId: span.sessionId,
      traceId: span.traceId,
      stack: errStack,
      meta: span.detail ? { detail: span.detail } : undefined,
    });
    return;
  }
  recordCompletedSpan(span, durationMs);
  const threshold = opts?.warnThresholdMs ?? 2_000;
  if (durationMs >= threshold) {
    recordDiagnostic({
      level: "warn",
      category: opts?.category ?? "freeze",
      message: `Slow operation '${span.name}' took ${durationMs}ms`,
      durationMs,
      sessionId: span.sessionId,
      traceId: span.traceId,
      meta: span.detail ? { detail: span.detail } : undefined,
    });
  }
}

/**
 * Read the bounded in-memory ring of finished spans, newest last. Optionally
 * filter to a single correlation id. This never touches disk.
 */
export function getRecentCompletedSpans(limit = 200, traceId?: string): CompletedDiagnosticSpan[] {
  const filtered = traceId === undefined ? completedSpans : completedSpans.filter((s) => s.traceId === traceId);
  return filtered.slice(-Math.max(1, limit)).map((s) => ({ ...s }));
}

export function getActiveDiagnosticSpans(): Array<ActiveDiagnosticSpan & { elapsedMs: number }> {
  const now = Date.now();
  return Array.from(activeSpans.values()).map((span) => ({
    ...span,
    elapsedMs: Math.max(0, now - span.startedAt),
  }));
}

export function getRecentBreadcrumbs(limit = 60): DiagnosticRecord[] {
  return breadcrumbs.slice(-Math.max(1, limit));
}

export function readDiagnosticsLogTail(maxLines = 200): string[] {
  flushFlightRecorderSync();
  const logPath = getDiagnosticsLogPath();
  if (!logPath || !existsSync(logPath)) return [];
  let fd: number | undefined;
  try {
    const size = statSync(logPath).size;
    if (size === 0) return [];
    const maxBytes = Math.min(size, 256 * 1024);
    const start = Math.max(0, size - maxBytes);
    const buf = Buffer.allocUnsafe(maxBytes);
    fd = openSync(logPath, "r");
    const bytesRead = readSync(fd, buf, 0, maxBytes, start);
    const content = buf.subarray(0, bytesRead).toString("utf8");
    const lines = content.split(/\r?\n/).filter((l) => l.trim().length > 0);
    return lines.slice(-Math.max(1, maxLines));
  } catch {
    return [];
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd); } catch { /* ignore */ }
    }
  }
}

export function clearDiagnosticsLogFile(): void {
  pendingLines = [];
  breadcrumbs.length = 0;
  const logPath = getDiagnosticsLogPath();
  if (logPath && existsSync(logPath)) {
    try {
      writeFileSync(logPath, "", "utf8");
    } catch {
      // ignore clear errors
    }
  }
}

export function __resetFlightRecorderForTest(): void {
  flushScheduler.cancel();
  pendingLines = [];
  breadcrumbs.length = 0;
  activeSpans.clear();
  completedSpans.length = 0;
  resolvedLogsDir = null;
}

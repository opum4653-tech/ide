/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { redactText } from "@ninide/logging-shared";
import { createRequire } from "node:module";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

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
  detail?: string;
}

const MAX_BREADCRUMBS = 150;
const MAX_LOG_BYTES = 8 * 1024 * 1024;
const MAX_ROTATED_FILES = 4;

const breadcrumbs: DiagnosticRecord[] = [];
const activeSpans = new Map<string, ActiveDiagnosticSpan>();
let spanSeq = 0;
let resolvedLogsDir: string | null = null;
let pendingLines: string[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;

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

export function flushFlightRecorderSync(): void {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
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
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushFlightRecorderSync();
  }, 150);
  flushTimer.unref?.();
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
  if (entry.immediate || entry.level === "error" || entry.level === "fatal" || pendingLines.length >= 25) {
    flushFlightRecorderSync();
  } else {
    scheduleFlush();
  }
  return rec;
}

export function beginDiagnosticSpan(name: string, opts?: { sessionId?: string; detail?: string }): string {
  spanSeq += 1;
  const id = `span-${spanSeq}`;
  activeSpans.set(id, {
    id,
    name,
    startedAt: Date.now(),
    ...(opts?.sessionId ? { sessionId: opts.sessionId } : {}),
    ...(opts?.detail ? { detail: scrubDiagnosticText(opts.detail).slice(0, 240) } : {}),
  });
  return id;
}

export function endDiagnosticSpan(id: string, opts?: { error?: unknown; warnThresholdMs?: number; category?: DiagnosticCategory }): void {
  const span = activeSpans.get(id);
  if (!span) return;
  activeSpans.delete(id);
  const durationMs = Date.now() - span.startedAt;
  if (opts?.error !== undefined) {
    const errMsg = opts.error instanceof Error ? opts.error.message : String(opts.error);
    const errStack = opts.error instanceof Error ? opts.error.stack : undefined;
    recordDiagnostic({
      level: "error",
      category: opts.category ?? "main",
      message: `Span '${span.name}' failed: ${errMsg}`,
      durationMs,
      sessionId: span.sessionId,
      stack: errStack,
      meta: span.detail ? { detail: span.detail } : undefined,
    });
    return;
  }
  const threshold = opts?.warnThresholdMs ?? 2_000;
  if (durationMs >= threshold) {
    recordDiagnostic({
      level: "warn",
      category: opts?.category ?? "freeze",
      message: `Slow operation '${span.name}' took ${durationMs}ms`,
      durationMs,
      sessionId: span.sessionId,
      meta: span.detail ? { detail: span.detail } : undefined,
    });
  }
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
  try {
    const content = readFileSync(logPath, "utf8");
    const lines = content.split(/\r?\n/).filter((l) => l.trim().length > 0);
    return lines.slice(-Math.max(1, maxLines));
  } catch {
    return [];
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
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  pendingLines = [];
  breadcrumbs.length = 0;
  activeSpans.clear();
  resolvedLogsDir = null;
}

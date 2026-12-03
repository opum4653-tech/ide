/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { performance } from "node:perf_hooks";
import { perfTraceMark } from "../observability/perfTrace";
import { recordDiagnostic } from "../diagnostics/flightRecorder";
import { writeIncidentReport } from "../diagnostics/incidentWriter";

export interface AgentActivitySnapshot {
  sessionId?: string;
  lastEventType?: string;
  activeTool?: string;
  lastEventAt?: number;
  eventCount: number;
}

const activity: AgentActivitySnapshot = {
  eventCount: 0,
};

let watchdogTimer: ReturnType<typeof setInterval> | null = null;
let lastTickMs = 0;

function formatMemMB(): string {
  const m = process.memoryUsage();
  const rss = Math.round(m.rss / (1024 * 1024));
  const heap = Math.round(m.heapUsed / (1024 * 1024));
  return `rss=${rss}MB heap=${heap}MB`;
}

function formatActivity(): string {
  if (!activity.lastEventType) return "agent=idle";
  const agoMs = activity.lastEventAt ? Math.round(Date.now() - activity.lastEventAt) : 0;
  return `session=${activity.sessionId ?? "?"} lastEvent=${activity.lastEventType} tool=${activity.activeTool ?? "none"} ago=${agoMs}ms events=${activity.eventCount}`;
}

export function writeTerminalDiagnostic(tag: string, message: string, detail?: unknown): void {
  const ts = new Date().toISOString();
  const suffix =
    detail instanceof Error
      ? `\n${detail.stack || detail.message}`
      : detail !== undefined
        ? ` | ${typeof detail === "string" ? detail : JSON.stringify(detail)}`
        : "";
  const line = `[${ts}] [${tag}] ${message} (${formatMemMB()} | ${formatActivity()})${suffix}\n`;
  try {
    process.stderr.write(line);
  } catch {
    // Fallback if stderr stream is closed
  }
  perfTraceMark(tag, { message, ...getAgentActivitySnapshot() });
  const isError = detail instanceof Error || /crash|freeze|gone|fatal/i.test(tag);
  recordDiagnostic({
    ts,
    level: isError ? "error" : "warn",
    category: /freeze|stall/i.test(tag) ? "freeze" : /crash|gone/i.test(tag) ? "crash" : "main",
    message: `${tag}: ${message}`,
    sessionId: activity.sessionId,
    activeTool: activity.activeTool,
    ...(detail instanceof Error ? { stack: detail.stack || detail.message } : detail !== undefined ? { meta: { detail } } : {}),
  });
}

export function recordAgentActivity(update: {
  sessionId?: string;
  eventType: string;
  activeTool?: string | null;
}): void {
  activity.sessionId = update.sessionId ?? activity.sessionId;
  activity.lastEventType = update.eventType;
  activity.lastEventAt = Date.now();
  activity.eventCount += 1;
  if (update.activeTool === null) {
    activity.activeTool = undefined;
  } else if (typeof update.activeTool === "string" && update.activeTool.length > 0) {
    activity.activeTool = update.activeTool;
  }
}

export function getAgentActivitySnapshot(): Readonly<AgentActivitySnapshot> {
  return { ...activity };
}

export function startEventLoopWatchdog(opts: { intervalMs?: number; stallThresholdMs?: number } = {}): () => void {
  if (watchdogTimer) return () => stopEventLoopWatchdog();
  const intervalMs = Math.max(250, opts.intervalMs ?? 1_000);
  const stallThresholdMs = Math.max(intervalMs + 250, opts.stallThresholdMs ?? 1_800);
  lastTickMs = performance.now();

  watchdogTimer = setInterval(() => {
    const now = performance.now();
    const elapsed = now - lastTickMs;
    lastTickMs = now;
    const stallMs = Math.round(elapsed - intervalMs);
    if (elapsed >= stallThresholdMs) {
      writeTerminalDiagnostic(
        stallMs >= 4_000 ? "ninide-freeze" : "ninide-stall",
        `Main event loop blocked for ${stallMs}ms`,
      );
      if (stallMs >= 4_000) {
        writeIncidentReport({
          kind: "eventloop.freeze",
          summary: `Main event loop blocked for ${stallMs}ms`,
          category: "freeze",
          stallMs,
          sessionId: activity.sessionId,
          activeTool: activity.activeTool,
          meta: { elapsed: Math.round(elapsed), threshold: stallThresholdMs },
        });
      }
    }
  }, intervalMs);

  watchdogTimer.unref?.();
  return () => stopEventLoopWatchdog();
}

export function stopEventLoopWatchdog(): void {
  if (!watchdogTimer) return;
  clearInterval(watchdogTimer);
  watchdogTimer = null;
}

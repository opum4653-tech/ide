/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type RendererDiagnosticLevel = "debug" | "info" | "warn" | "error" | "fatal";
export type RendererDiagnosticCategory =
  | "main"
  | "renderer"
  | "agent"
  | "tool"
  | "ipc"
  | "freeze"
  | "crash"
  | "browser";

export interface RendererDiagnosticEntry {
  level: RendererDiagnosticLevel;
  category: RendererDiagnosticCategory;
  message: string;
  sessionId?: string;
  activeTool?: string;
  durationMs?: number;
  stack?: string;
  incidentKind?: "renderer.errorBoundary" | "renderer.freeze" | "renderer.error" | "agent.fatalError";
  meta?: Record<string, unknown>;
}

export interface DiagnosticsIncidentItem {
  id: string;
  kind: string;
  capturedAt: string;
  summary: string;
  filePath: string;
  sessionId?: string;
  activeTool?: string;
  stallMs?: number;
}

export interface DiagnosticsSummaryResponse {
  logsDir: string | null;
  diagnosticsLogPath: string | null;
  incidentsDir: string | null;
  incidents: DiagnosticsIncidentItem[];
  recentLines: string[];
  activeSpans: Array<{ id: string; name: string; elapsedMs: number; sessionId?: string; detail?: string }>;
}

type RawWindowApi = {
  apiVersion?: number;
  invoke?: (channel: string, args?: unknown) => Promise<unknown>;
};

const pendingBatch: RendererDiagnosticEntry[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let watchdogsInstalled = false;
let windowStart = 0;
let windowCount = 0;
let frameWatchdogStop: (() => void) | null = null;

function rawInvoke(channel: string, args?: unknown): Promise<unknown> | undefined {
  if (typeof window === "undefined") return undefined;
  const api = (window as Window & { api?: RawWindowApi }).api;
  if (!api || api.apiVersion !== 1 || typeof api.invoke !== "function") return undefined;
  return api.invoke(channel, args);
}

export function flushRendererDiagnostics(): void {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (pendingBatch.length === 0) return;
  const batch = pendingBatch.splice(0, 40);
  void rawInvoke("diagnostics:record", { entries: batch })?.catch(() => undefined);
}

export function recordRendererDiagnostic(entry: RendererDiagnosticEntry): void {
  if (typeof window === "undefined") return;
  const now = Date.now();
  if (now - windowStart > 1000) {
    windowStart = now;
    windowCount = 0;
  }
  windowCount += 1;
  if (windowCount > 30) return;

  pendingBatch.push({
    ...entry,
    message: entry.message.slice(0, 1200),
    ...(entry.stack ? { stack: entry.stack.slice(0, 3500) } : {}),
  });
  if (entry.level === "error" || entry.level === "fatal" || entry.incidentKind || pendingBatch.length >= 15) {
    flushRendererDiagnostics();
    return;
  }
  if (flushTimer === null) {
    flushTimer = setTimeout(() => {
      flushTimer = null;
      flushRendererDiagnostics();
    }, 650);
  }
}

export function installRendererDiagnosticWatchdogs(getSessionId?: () => string | null): () => void {
  if (typeof window === "undefined") return () => undefined;
  if (watchdogsInstalled) return () => undefined;
  watchdogsInstalled = true;

  const BENIGN_RESIZE_OBSERVER_RE =
    /^ResizeObserver loop (?:completed with undelivered notifications|limit exceeded)\.?$/i;

  const onError = (event: ErrorEvent) => {
    const err = event.error as Error | undefined;
    const message = event.message || err?.message || "Uncaught window error";
    if (BENIGN_RESIZE_OBSERVER_RE.test(message.trim())) return;
    recordRendererDiagnostic({
      level: "error",
      category: "renderer",
      message,
      stack: err?.stack ?? (event.filename ? `${event.filename}:${event.lineno}:${event.colno}` : undefined),
      sessionId: getSessionId?.() ?? undefined,
      incidentKind: "renderer.error",
    });
  };

  const onRejection = (event: PromiseRejectionEvent) => {
    const reason = event.reason;
    const msg = reason instanceof Error ? reason.message : String(reason ?? "Unhandled promise rejection");
    recordRendererDiagnostic({
      level: "error",
      category: "renderer",
      message: `Unhandled rejection: ${msg}`,
      stack: reason instanceof Error ? reason.stack : undefined,
      sessionId: getSessionId?.() ?? undefined,
      incidentKind: "renderer.error",
    });
  };

  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let lastBeatAt = performance.now();
  const resetHeartbeatBaseline = () => {
    lastBeatAt = performance.now();
  };
  const checkHeartbeat = () => {
    const now = performance.now();
    const gap = now - lastBeatAt;
    lastBeatAt = now;
    if (document.visibilityState !== "visible") return;
    // Occluded/unfocused Chromium tabs throttle background timers; require larger gap when unfocused
    const isFocused = typeof document.hasFocus === "function" ? document.hasFocus() : true;
    const warnThresholdMs = isFocused ? 2_000 : 10_000;
    const freezeThresholdMs = isFocused ? 4_000 : 12_000;
    if (gap >= warnThresholdMs) {
      recordRendererDiagnostic({
        level: gap >= freezeThresholdMs ? "error" : "warn",
        category: "freeze",
        message: `Renderer UI thread blocked for ${Math.round(gap)}ms`,
        durationMs: Math.round(gap),
        sessionId: getSessionId?.() ?? undefined,
        ...(gap >= freezeThresholdMs ? { incidentKind: "renderer.freeze" as const } : {}),
      });
    }
  };
  heartbeatTimer = setInterval(checkHeartbeat, 500);
  document.addEventListener("visibilitychange", resetHeartbeatBaseline);
  window.addEventListener("focus", resetHeartbeatBaseline);
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);

  frameWatchdogStop = () => {
    watchdogsInstalled = false;
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
    document.removeEventListener("visibilitychange", resetHeartbeatBaseline);
    window.removeEventListener("focus", resetHeartbeatBaseline);
    if (heartbeatTimer !== null) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    flushRendererDiagnostics();
  };
  return frameWatchdogStop;
}

export async function fetchDiagnosticsSummary(maxLines = 200): Promise<DiagnosticsSummaryResponse> {
  const res = await rawInvoke("diagnostics:summary", { maxLines });
  return (res as DiagnosticsSummaryResponse) ?? {
    logsDir: null,
    diagnosticsLogPath: null,
    incidentsDir: null,
    incidents: [],
    recentLines: [],
    activeSpans: [],
  };
}

export async function fetchDiagnosticsReportText(maxLines = 150): Promise<string> {
  const res = (await rawInvoke("diagnostics:report", { maxLines })) as { text?: string } | undefined;
  return res?.text ?? "";
}

export async function exportDiagnosticsReport(path?: string): Promise<{ ok: boolean; path?: string; bytes?: number; error?: string }> {
  const res = await rawInvoke("diagnostics:export", path ? { path } : {});
  return (res as { ok: boolean; path?: string; bytes?: number; error?: string }) ?? { ok: false, error: "Diagnostics unavailable" };
}

export async function openDiagnosticsFolder(): Promise<{ ok: boolean; logsDir: string | null; error?: string }> {
  const res = await rawInvoke("diagnostics:openFolder");
  return (res as { ok: boolean; logsDir: string | null; error?: string }) ?? { ok: false, logsDir: null };
}

export async function clearDiagnosticsLogs(): Promise<{ ok: boolean }> {
  const res = await rawInvoke("diagnostics:clear");
  return (res as { ok: boolean }) ?? { ok: false };
}

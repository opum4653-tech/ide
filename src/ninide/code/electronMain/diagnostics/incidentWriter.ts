/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
  flushFlightRecorderSync,
  getActiveDiagnosticSpans,
  getDiagnosticsLogPath,
  getFlightRecorderLogsDir,
  getRecentBreadcrumbs,
  readDiagnosticsLogTail,
  recordDiagnostic,
  scrubDiagnosticText,
  type DiagnosticCategory,
  type DiagnosticRecord,
} from "./flightRecorder";
import { getAgentActivitySnapshot } from "../runtime/stallWatchdog";

export type IncidentKind =
  | "main.uncaughtException"
  | "main.unhandledRejection"
  | "window.unresponsive"
  | "renderer.gone"
  | "renderer.errorBoundary"
  | "renderer.freeze"
  | "renderer.error"
  | "child.gone"
  | "eventloop.freeze"
  | "agent.fatalError"
  | "preload.error";

export interface IncidentReport {
  schema: "ninide.incident.v1";
  id: string;
  kind: IncidentKind;
  capturedAt: string;
  summary: string;
  stack?: string;
  sessionId?: string;
  activeTool?: string;
  stallMs?: number;
  memoryMB: { rss: number; heapUsed: number; external: number };
  versions: {
    electron?: string;
    chrome?: string;
    node: string;
    platform: string;
    arch: string;
  };
  activeSpans: Array<{ name: string; elapsedMs: number; sessionId?: string; detail?: string }>;
  breadcrumbs: DiagnosticRecord[];
  meta?: Record<string, unknown>;
}

export interface IncidentSummaryItem {
  id: string;
  kind: IncidentKind;
  capturedAt: string;
  summary: string;
  filePath: string;
  sessionId?: string;
  activeTool?: string;
  stallMs?: number;
}

const MAX_INCIDENT_FILES = 40;
const INCIDENT_COOLDOWN_MS = 4_000;
const lastIncidentAtByKind = new Map<string, number>();
let incidentEmitter: ((payload: IncidentSummaryItem) => void) | null = null;

export function bindIncidentRendererEmitter(fn: ((payload: IncidentSummaryItem) => void) | null): void {
  incidentEmitter = fn;
}

export function getIncidentsDir(): string | null {
  const base = getFlightRecorderLogsDir();
  return base ? join(base, "incidents") : null;
}

function pruneIncidentsDir(dir: string): void {
  try {
    const entries = readdirSync(dir)
      .filter((name) => /^incident-.*\.json$/.test(name))
      .map((name) => {
        const full = join(dir, name);
        try {
          return { full, mtime: statSync(full).mtimeMs };
        } catch {
          return null;
        }
      })
      .filter((item): item is { full: string; mtime: number } => item !== null)
      .sort((a, b) => b.mtime - a.mtime);
    for (const stale of entries.slice(MAX_INCIDENT_FILES)) {
      try {
        rmSync(stale.full, { force: true });
      } catch {
        // ignore cleanup error
      }
    }
  } catch {
    // ignore listing error
  }
}

export function writeIncidentReport(opts: {
  kind: IncidentKind;
  summary: string;
  category?: DiagnosticCategory;
  stack?: string;
  sessionId?: string;
  activeTool?: string;
  stallMs?: number;
  meta?: Record<string, unknown>;
  bypassCooldown?: boolean;
}): IncidentSummaryItem | null {
  const now = Date.now();
  const prevAt = lastIncidentAtByKind.get(opts.kind) ?? 0;
  if (!opts.bypassCooldown && now - prevAt < INCIDENT_COOLDOWN_MS) {
    return null;
  }
  lastIncidentAtByKind.set(opts.kind, now);

  const activity = getAgentActivitySnapshot();
  const mem = process.memoryUsage();
  const capturedAt = new Date(now).toISOString();
  const safeKind = opts.kind.replace(/[^a-zA-Z0-9.-]/g, "-");
  const stamp = capturedAt.replace(/[:.]/g, "-");
  const id = `${stamp}-${safeKind}`;

  recordDiagnostic({
    ts: capturedAt,
    level: opts.kind.includes("crash") || opts.kind.includes("Exception") || opts.kind.includes("gone") ? "fatal" : "error",
    category: opts.category ?? (opts.kind.includes("freeze") || opts.kind.includes("unresponsive") ? "freeze" : "crash"),
    message: `[INCIDENT:${opts.kind}] ${opts.summary}`,
    sessionId: opts.sessionId ?? activity.sessionId,
    activeTool: opts.activeTool ?? activity.activeTool,
    durationMs: opts.stallMs,
    stack: opts.stack,
    meta: opts.meta,
    immediate: true,
  });
  flushFlightRecorderSync();

  const report: IncidentReport = {
    schema: "ninide.incident.v1",
    id,
    kind: opts.kind,
    capturedAt,
    summary: scrubDiagnosticText(opts.summary).slice(0, 1200),
    ...(opts.stack ? { stack: scrubDiagnosticText(opts.stack).slice(0, 4000) } : {}),
    ...(opts.sessionId || activity.sessionId ? { sessionId: opts.sessionId ?? activity.sessionId } : {}),
    ...(opts.activeTool || activity.activeTool ? { activeTool: opts.activeTool ?? activity.activeTool } : {}),
    ...(opts.stallMs !== undefined ? { stallMs: opts.stallMs } : {}),
    memoryMB: {
      rss: Math.round(mem.rss / (1024 * 1024)),
      heapUsed: Math.round(mem.heapUsed / (1024 * 1024)),
      external: Math.round(mem.external / (1024 * 1024)),
    },
    versions: {
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.version,
      platform: process.platform,
      arch: process.arch,
    },
    activeSpans: getActiveDiagnosticSpans().map(({ name, elapsedMs, sessionId, detail }) => ({
      name,
      elapsedMs,
      ...(sessionId ? { sessionId } : {}),
      ...(detail ? { detail } : {}),
    })),
    breadcrumbs: getRecentBreadcrumbs(60),
    ...(opts.meta ? { meta: opts.meta } : {}),
  };

  const dir = getIncidentsDir();
  if (!dir) return null;
  const filePath = join(dir, `incident-${id}.json`);
  try {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(filePath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    pruneIncidentsDir(dir);
  } catch {
    return null;
  }

  const item: IncidentSummaryItem = {
    id,
    kind: report.kind,
    capturedAt: report.capturedAt,
    summary: report.summary,
    filePath,
    ...(report.sessionId ? { sessionId: report.sessionId } : {}),
    ...(report.activeTool ? { activeTool: report.activeTool } : {}),
    ...(report.stallMs !== undefined ? { stallMs: report.stallMs } : {}),
  };
  try {
    incidentEmitter?.(item);
  } catch {
    // ignore emitter failure
  }
  return item;
}

export function listIncidentReports(limit = 30): IncidentSummaryItem[] {
  const dir = getIncidentsDir();
  if (!dir || !existsSync(dir)) return [];
  try {
    const files = readdirSync(dir)
      .filter((name) => /^incident-.*\.json$/.test(name))
      .map((name) => {
        const full = join(dir, name);
        try {
          return { full, mtime: statSync(full).mtimeMs };
        } catch {
          return null;
        }
      })
      .filter((entry): entry is { full: string; mtime: number } => entry !== null)
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, Math.max(1, limit));

    const out: IncidentSummaryItem[] = [];
    for (const file of files) {
      try {
        const parsed = JSON.parse(readFileSync(file.full, "utf8")) as Partial<IncidentReport>;
        if (!parsed.kind || !parsed.capturedAt) continue;
        out.push({
          id: parsed.id ?? file.full,
          kind: parsed.kind,
          capturedAt: parsed.capturedAt,
          summary: parsed.summary ?? "",
          filePath: file.full,
          ...(parsed.sessionId ? { sessionId: parsed.sessionId } : {}),
          ...(parsed.activeTool ? { activeTool: parsed.activeTool } : {}),
          ...(parsed.stallMs !== undefined ? { stallMs: parsed.stallMs } : {}),
        });
      } catch {
        // skip corrupt incident file
      }
    }
    return out;
  } catch {
    return [];
  }
}

export function readIncidentDetail(filePath: string): IncidentReport | null {
  try {
    if (!existsSync(filePath)) return null;
    return JSON.parse(readFileSync(filePath, "utf8")) as IncidentReport;
  } catch {
    return null;
  }
}

export function clearIncidentReports(): void {
  lastIncidentAtByKind.clear();
  const dir = getIncidentsDir();
  if (!dir || !existsSync(dir)) return;
  try {
    for (const name of readdirSync(dir)) {
      if (/^incident-.*\.json$/.test(name)) {
        try {
          rmSync(join(dir, name), { force: true });
        } catch {
          // ignore cleanup failure
        }
      }
    }
  } catch {
    // ignore
  }
}

export function buildDebugReportText(maxLines = 150): string {
  const logsDir = getFlightRecorderLogsDir() ?? "(unavailable)";
  const diagLog = getDiagnosticsLogPath() ?? "(unavailable)";
  const incidentsDir = getIncidentsDir() ?? "(unavailable)";
  const incidents = listIncidentReports(5);
  const tail = readDiagnosticsLogTail(maxLines);
  const activeSpans = getActiveDiagnosticSpans();
  const mem = process.memoryUsage();

  const header = [
    "=== NinIDE Diagnostic & Flight Recorder Report ===",
    `Generated: ${new Date().toISOString()}`,
    `Platform: ${process.platform} ${process.arch} | Node ${process.version} | Electron ${process.versions.electron ?? "n/a"} | Chrome ${process.versions.chrome ?? "n/a"}`,
    `Memory: rss=${Math.round(mem.rss / 1048576)}MB heapUsed=${Math.round(mem.heapUsed / 1048576)}MB`,
    `Logs Dir: ${logsDir}`,
    `Diagnostics Log: ${diagLog}`,
    `Incidents Dir: ${incidentsDir}`,
    "",
  ];

  const spanSection = [
    `--- Active In-Flight Operations (${activeSpans.length}) ---`,
    ...(activeSpans.length === 0
      ? ["(none)"]
      : activeSpans.map((s) => `- ${s.name} (${s.elapsedMs}ms)${s.sessionId ? ` session=${s.sessionId}` : ""}${s.detail ? ` detail=${s.detail}` : ""}`)),
    "",
  ];

  const incidentSection = [
    `--- Recent Incidents (${incidents.length}) ---`,
    ...(incidents.length === 0
      ? ["(no recorded incidents)"]
      : incidents.flatMap((item) => {
          const detail = readIncidentDetail(item.filePath);
          const lines = [
            `[${item.capturedAt}] ${item.kind}: ${item.summary}`,
            `  file: ${item.filePath}`,
          ];
          if (detail?.activeSpans?.length) {
            lines.push(`  spans: ${detail.activeSpans.map((s) => `${s.name}(${s.elapsedMs}ms)`).join(", ")}`);
          }
          if (detail?.stack) {
            lines.push(`  stack:\n    ${detail.stack.split(/\r?\n/).slice(0, 8).join("\n    ")}`);
          }
          return lines;
        })),
    "",
  ];

  const tailSection = [
    `--- Recent Diagnostics Tail (last ${tail.length} lines) ---`,
    ...(tail.length === 0 ? ["(empty)"] : tail),
  ];

  return [...header, ...spanSection, ...incidentSection, ...tailSection].join("\n");
}

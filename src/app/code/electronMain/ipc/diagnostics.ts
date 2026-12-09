/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { shell, dialog, type BrowserWindow } from "electron";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { product } from "@app/product";
import { wrapIpcHandler } from "./wrap";
import { assertMainFrameSender } from "./senderValidation";
import { confirmDangerousAction } from "./nativeConfirm";
import { requireApprovedSavePath } from "./savePathApproval";
import {
  clearDiagnosticsLogFile,
  getActiveDiagnosticSpans,
  getDiagnosticsLogPath,
  getFlightRecorderLogsDir,
  readDiagnosticsLogTail,
  recordDiagnostic,
  type DiagnosticCategory,
  type DiagnosticLevel,
} from "../diagnostics/flightRecorder";
import {
  buildDebugReportText,
  clearIncidentReports,
  getIncidentsDir,
  listIncidentReports,
  writeIncidentReport,
  type IncidentKind,
} from "../diagnostics/incidentWriter";
import { app } from "electron";
import { agentHome } from "@app/storage";
import { resetFreshRuntimeState } from "../diagnostics/runtimeRecovery";

interface RendererDiagnosticEntryInput {
  level?: DiagnosticLevel;
  category?: DiagnosticCategory;
  message?: string;
  sessionId?: string;
  activeTool?: string;
  durationMs?: number;
  stack?: string;
  incidentKind?: IncidentKind;
  meta?: Record<string, unknown>;
}

const VALID_LEVELS = new Set<DiagnosticLevel>(["debug", "info", "warn", "error", "fatal"]);
const VALID_CATEGORIES = new Set<DiagnosticCategory>([
  "main",
  "renderer",
  "agent",
  "tool",
  "ipc",
  "freeze",
  "crash",
  "browser",
]);
const VALID_INCIDENT_KINDS = new Set<IncidentKind>([
  "renderer.errorBoundary",
  "renderer.freeze",
  "renderer.error",
  "agent.fatalError",
]);

export function registerDiagnosticsIpc(getWindow: () => BrowserWindow | null): void {
  wrapIpcHandler(
    "diagnostics:record",
    (e, args: { entries?: RendererDiagnosticEntryInput[] } | undefined) => {
      assertMainFrameSender(e, getWindow, "diagnostics:record");
      const entries = Array.isArray(args?.entries) ? args.entries.slice(0, 40) : [];
      let accepted = 0;
      for (const item of entries) {
        if (!item || typeof item.message !== "string" || !item.message.trim()) continue;
        const level = item.level && VALID_LEVELS.has(item.level) ? item.level : "warn";
        const category = item.category && VALID_CATEGORIES.has(item.category) ? item.category : "renderer";
        const message = item.message.slice(0, 1200);
        const sessionId = typeof item.sessionId === "string" ? item.sessionId.slice(0, 64) : undefined;
        const activeTool = typeof item.activeTool === "string" ? item.activeTool.slice(0, 64) : undefined;
        const durationMs = typeof item.durationMs === "number" && Number.isFinite(item.durationMs) ? item.durationMs : undefined;
        const stack = typeof item.stack === "string" ? item.stack.slice(0, 3500) : undefined;
        const meta = item.meta && typeof item.meta === "object" && !Array.isArray(item.meta) ? item.meta : undefined;

        if (item.incidentKind && VALID_INCIDENT_KINDS.has(item.incidentKind)) {
          writeIncidentReport({
            kind: item.incidentKind,
            summary: message,
            category,
            stack,
            sessionId,
            activeTool,
            stallMs: category === "freeze" ? durationMs : undefined,
            meta,
          });
        } else {
          recordDiagnostic({
            level,
            category,
            message,
            sessionId,
            activeTool,
            durationMs,
            stack,
            meta,
          });
        }
        accepted += 1;
      }
      return { accepted };
    },
  );

  wrapIpcHandler(
    "diagnostics:summary",
    async (_e, args: { maxLines?: number } | undefined) => {
      const maxLines = Math.min(500, Math.max(20, Math.floor(args?.maxLines ?? 200)));
      return {
        logsDir: getFlightRecorderLogsDir(),
        diagnosticsLogPath: getDiagnosticsLogPath(),
        incidentsDir: getIncidentsDir(),
        incidents: listIncidentReports(25),
        recentLines: readDiagnosticsLogTail(maxLines),
        activeSpans: getActiveDiagnosticSpans(),
      };
    },
  );

  wrapIpcHandler(
    "diagnostics:report",
    async (_e, args: { maxLines?: number } | undefined) => {
      const maxLines = Math.min(600, Math.max(30, Math.floor(args?.maxLines ?? 150)));
      return { text: buildDebugReportText(maxLines) };
    },
  );

  wrapIpcHandler(
    "diagnostics:export",
    async (_e, args: { path?: string } | undefined) => {
      let target: string | undefined = typeof args?.path === "string" && args.path.trim() ? args.path.trim() : undefined;
      if (!target) {
        const win = getWindow();
        const stamp = new Date().toISOString().slice(0, 10);
        const saveRes = await dialog.showSaveDialog(win ?? undefined as never, {
          title: `Export ${product.nameShort} Debug Report`,
          defaultPath: join(getFlightRecorderLogsDir() ?? "", `app-debug-${stamp}.log`),
          filters: [{ name: "Log Files", extensions: ["log", "txt"] }],
        });
        if (saveRes.canceled || !saveRes.filePath) {
          return { ok: false, error: "Export canceled" };
        }
        target = saveRes.filePath;
      } else {
        target = requireApprovedSavePath(target);
      }

      const content = buildDebugReportText(500);
      await writeFile(target, content, "utf8");
      return { ok: true, path: target, bytes: Buffer.byteLength(content, "utf8") };
    },
  );

  wrapIpcHandler(
    "diagnostics:openFolder",
    async () => {
      const logsDir = getFlightRecorderLogsDir();
      if (!logsDir) return { ok: false, logsDir: null, error: "Logs directory unavailable" };
      const err = await shell.openPath(logsDir);
      return err ? { ok: false, logsDir, error: err } : { ok: true, logsDir };
    },
  );

  wrapIpcHandler(
    "diagnostics:clear",
    async () => {
      await confirmDangerousAction({
        window: getWindow(),
        title: "Clear Diagnostic Logs",
        message: "Clear local diagnostic logs and crash/freeze incident reports?",
        detail: "This deletes saved debug traces and incident reports cleanly.",
        confirmLabel: "Clear",
      });
      clearDiagnosticsLogFile();
      clearIncidentReports();
      return { ok: true };
    },
  );

  wrapIpcHandler(
    "diagnostics:reset-fresh",
    async () => {
      const report = resetFreshRuntimeState(app.getPath("userData"), agentHome());
      clearDiagnosticsLogFile();
      return { ok: true, report };
    },
  );
}

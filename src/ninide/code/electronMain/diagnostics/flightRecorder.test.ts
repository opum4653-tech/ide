/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  __resetFlightRecorderForTest,
  beginDiagnosticSpan,
  clearDiagnosticsLogFile,
  configureFlightRecorderLogsDir,
  endDiagnosticSpan,
  flushFlightRecorderSync,
  getDiagnosticsLogPath,
  readDiagnosticsLogTail,
  recordDiagnostic,
  scrubDiagnosticText,
} from "./flightRecorder";
import {
  buildDebugReportText,
  clearIncidentReports,
  listIncidentReports,
  writeIncidentReport,
} from "./incidentWriter";

const dirs: string[] = [];

afterEach(() => {
  clearIncidentReports();
  clearDiagnosticsLogFile();
  __resetFlightRecorderForTest();
  for (const d of dirs.splice(0)) {
    rmSync(d, { recursive: true, force: true });
  }
});

describe("flightRecorder & incidentWriter", () => {
  it("scrubs secrets, writes breadcrumbs to diagnostics.log, and records incident files", () => {
    const dir = mkdtempSync(join(tmpdir(), "ninide-diag-"));
    dirs.push(dir);
    configureFlightRecorderLogsDir(dir);

    const leaked = "sk-proj-abcdefghijklmnopqrstuvwxyz123456";
    expect(scrubDiagnosticText(`token=${leaked}`)).not.toContain("abcdefghijklmnopqrstuvwxyz");

    const spanId = beginDiagnosticSpan("repomap.build", { sessionId: "sess-1", detail: "test-repo" });
    recordDiagnostic({
      level: "warn",
      category: "renderer",
      message: "Frame stalled briefly",
      durationMs: 1800,
      sessionId: "sess-1",
    });
    flushFlightRecorderSync();

    const incident = writeIncidentReport({
      kind: "window.unresponsive",
      summary: "UI thread frozen while indexing",
      stallMs: 5100,
      sessionId: "sess-1",
      bypassCooldown: true,
    });
    endDiagnosticSpan(spanId, { warnThresholdMs: 0, category: "freeze" });

    expect(incident).not.toBeNull();
    expect(listIncidentReports(10)).toHaveLength(1);

    const tail = readDiagnosticsLogTail(20);
    expect(tail.some((line) => line.includes("window.unresponsive"))).toBe(true);
    const diskLog = readFileSync(getDiagnosticsLogPath()!, "utf8");
    expect(diskLog).toContain("Frame stalled briefly");

    const reportText = buildDebugReportText(50);
    expect(reportText).toContain("NinIDE Diagnostic & Flight Recorder Report");
    expect(reportText).toContain("window.unresponsive");
    expect(reportText).toContain("repomap.build");
  });
});

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { app } from "electron";
import { join } from "node:path";

import { setDefaultLogFile } from "@app/logging-main";
import { configureFlightRecorderLogsDir } from "./diagnostics/flightRecorder";

export function refreshDefaultLogFile(): void {
  try {
    const customLogs = process.env.APP_LOGS_DIR?.trim();
    const logsDir = customLogs || app.getPath("logs");
    setDefaultLogFile(join(logsDir, "app.log"));
    configureFlightRecorderLogsDir(logsDir);
  } catch (error) {
    setDefaultLogFile(null);
    configureFlightRecorderLogsDir(null);
    console.error("[log-bootstrap] failed to resolve logs dir:", error);
  }
}

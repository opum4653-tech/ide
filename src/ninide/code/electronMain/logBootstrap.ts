/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { app } from "electron";
import { join } from "node:path";

import { setDefaultLogFile } from "@ninide/logging-main";
import { configureFlightRecorderLogsDir } from "./diagnostics/flightRecorder";

export function refreshDefaultLogFile(): void {
  try {
    const logsDir = app.getPath("logs");
    setDefaultLogFile(join(logsDir, "ninide.log"));
    configureFlightRecorderLogsDir(logsDir);
  } catch (error) {
    setDefaultLogFile(null);
    configureFlightRecorderLogsDir(null);
    console.error("[log-bootstrap] failed to resolve logs dir:", error);
  }
}

refreshDefaultLogFile();

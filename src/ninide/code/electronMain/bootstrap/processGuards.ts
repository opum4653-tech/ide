/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createMainLogger } from "@ninide/logging-main";
import { writeTerminalDiagnostic } from "../runtime/stallWatchdog";
import { writeIncidentReport } from "../diagnostics/incidentWriter";
import { isRecoverableMainError } from "../host/hostModules/bootstrap/sessionCrashGuard";

let installed = false;

export function installProcessGuards(): void {
  if (installed) return;
  installed = true;

  const logger = createMainLogger({ serviceName: "process-guards" });

  process.on("unhandledRejection", (reason, _promise) => {
    writeTerminalDiagnostic("ninide-crash", "main process unhandledRejection", reason);
    writeIncidentReport({
      kind: "main.unhandledRejection",
      summary: reason instanceof Error ? reason.message : String(reason),
      category: "crash",
      stack: reason instanceof Error ? reason.stack : undefined,
    });
    logger.error(
      {
        err: reason,
        kind: "unhandledRejection",
        traceId: "global",
      },
      "main process unhandledRejection",
    );
  });

  process.on("uncaughtException", (err, origin) => {
    const recoverable = isRecoverableMainError(err);
    const originName = typeof origin === "string" ? origin : "unknown";
    writeTerminalDiagnostic(
      "ninide-crash",
      `main process uncaughtException (${originName}, recoverable=${String(recoverable)})`,
      err,
    );
    writeIncidentReport({
      kind: "main.uncaughtException",
      summary: `${err instanceof Error ? err.message : String(err)} (origin=${originName}, recoverable=${String(recoverable)})`,
      category: "crash",
      stack: err instanceof Error ? err.stack : undefined,
      meta: { origin: originName, recoverable },
    });
    if (recoverable) {
      logger.error(
        {
          err,
          origin: typeof origin === "string" ? origin : "unknown",
          kind: "uncaughtException",
          recoverable: true,
          traceId: "global",
        },
        "main process recoverable uncaughtException contained",
      );
      return;
    }
    logger.fatal(
      {
        err,
        origin: typeof origin === "string" ? origin : "unknown",
        kind: "uncaughtException",
        recoverable: false,
        traceId: "global",
      },
      "main process uncaughtException — contained to prevent silent exit",
    );
  });
}

export function __resetProcessGuardsForTest(): void {
  installed = false;
}

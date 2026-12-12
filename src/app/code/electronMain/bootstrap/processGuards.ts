/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createMainLogger } from "@app/logging-main";
import { writeTerminalDiagnostic } from "../runtime/stallWatchdog";
import { writeIncidentReport } from "../diagnostics/incidentWriter";
import { recordMainCrash } from "../runtime/crashpad";
import { isRecoverableMainError } from "../host/agent/composition/sessionCrashGuard";

export interface ProcessGuardsOptions {
  crashpadDir?: string;
}

let installed = false;

export function installProcessGuards(opts: ProcessGuardsOptions = {}): void {
  if (installed) return;
  installed = true;

  const logger = createMainLogger({ serviceName: "process-guards" });
  const crashpadDir = opts.crashpadDir;

  const persistCrash = (kind: "uncaughtException" | "unhandledRejection", err: unknown): void => {
    if (!crashpadDir) return;
    try {
      recordMainCrash(crashpadDir, {
        kind,
        name: err instanceof Error ? err.name : undefined,
        message: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
      });
    } catch {
      // Ignore secondary crash persistence failures.
    }
  };

  process.on("unhandledRejection", (reason, _promise) => {
    persistCrash("unhandledRejection", reason);
    writeTerminalDiagnostic("app-crash", "main process unhandledRejection", reason);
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
    persistCrash("uncaughtException", err);
    const recoverable = isRecoverableMainError(err);
    const originName = typeof origin === "string" ? origin : "unknown";
    writeTerminalDiagnostic(
      "app-crash",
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

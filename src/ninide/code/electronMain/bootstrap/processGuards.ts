/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createMainLogger } from "@ninide/logging-main";

let installed = false;

export function installProcessGuards(): void {
  if (installed) return;
  installed = true;

  const logger = createMainLogger({ serviceName: "process-guards" });

  process.on("unhandledRejection", (reason, promise) => {
     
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

    logger.fatal(
      {
        err,
        origin: typeof origin === "string" ? origin : "unknown",
        kind: "uncaughtException",
        traceId: "global",
      },
      "main process uncaughtException — terminating",
    );
  });
}

export function __resetProcessGuardsForTest(): void {
  installed = false;
}

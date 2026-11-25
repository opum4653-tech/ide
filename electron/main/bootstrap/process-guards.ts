 






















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

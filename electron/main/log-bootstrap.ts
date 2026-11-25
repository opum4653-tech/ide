 









import { app } from "electron";
import { join } from "node:path";

import { setDefaultLogFile } from "@ninide/logging-main";

try {
  const logsDir = app.getPath("logs");
  setDefaultLogFile(join(logsDir, "ninide.log"));
} catch (error) {
  setDefaultLogFile(null);
  console.error("[log-bootstrap] failed to resolve logs dir:", error);
}

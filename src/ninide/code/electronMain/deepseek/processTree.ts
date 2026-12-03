/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn } from "node:child_process";

/**
 * Terminates a process and its entire descendant tree on Windows and POSIX.
 */
export function killProcessTree(pid: number | undefined, signal: NodeJS.Signals = "SIGKILL"): void {
  if (!pid || !Number.isFinite(pid) || pid <= 0) return;

  if (process.platform === "win32") {
    try {
      const killer = spawn("taskkill", ["/PID", String(pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
        detached: true,
      });
      killer.unref();
    } catch {
      try {
        process.kill(pid, signal);
      } catch {
        // already exited
      }
    }
    return;
  }

  try {
    process.kill(-pid, signal);
  } catch {
    try {
      process.kill(pid, signal);
    } catch {
      // already exited
    }
  }
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { unlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { WINDOWS_STA_WORKER_SCRIPT } from "./windowsStaScript";

interface PendingRequest {
  resolve: (value: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

class WindowsStaHelperSession {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private ready = false;
  private scriptPath: string | null = null;
  private readonly pending = new Map<string, PendingRequest>();

  private ensureStarted(): ChildProcessWithoutNullStreams {
    if (this.proc && !this.proc.killed && this.proc.exitCode === null) {
      return this.proc;
    }
    const scriptPath = join(os.tmpdir(), `cu-helper-${process.pid}-${Date.now().toString(36)}.ps1`);
    writeFileSync(scriptPath, `\uFEFF${WINDOWS_STA_WORKER_SCRIPT}`, { encoding: "utf8", mode: 0o600 });
    this.scriptPath = scriptPath;
    const child = spawn(
      "powershell.exe",
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-File", scriptPath],
      {
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      },
    );

    const rl = createInterface({ input: child.stdout, crlfDelay: Infinity });
    rl.on("line", (line) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith("{")) return;
      try {
        const parsed = JSON.parse(trimmed) as { id?: string; payload?: Record<string, unknown> };
        const id = typeof parsed.id === "string" ? parsed.id : "";
        const req = this.pending.get(id);
        if (!req) return;
        this.pending.delete(id);
        clearTimeout(req.timer);
        req.resolve(parsed.payload ?? { ok: false, error: "Empty helper payload" });
      } catch {
        // Ignore non-JSON diagnostic noise
      }
    });

    child.once("exit", () => {
      this.proc = null;
      this.ready = false;
      for (const [id, req] of this.pending.entries()) {
        clearTimeout(req.timer);
        req.reject(new Error("Windows STA computer-use helper exited unexpectedly"));
        this.pending.delete(id);
      }
    });

    this.proc = child;
    this.ready = true;
    return child;
  }

  async sendCommand(op: string, payload: Record<string, unknown> = {}, timeoutMs = 15_000): Promise<Record<string, unknown>> {
    if (process.platform !== "win32") {
      throw new Error(`Windows Desktop Engine is only active on win32 (current: ${process.platform})`);
    }
    const child = this.ensureStarted();
    const id = randomUUID();
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Windows helper timed out on op '${op}' after ${timeoutMs}ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      const msg = JSON.stringify({ id, op, ...payload });
      child.stdin.write(`${msg}\n`, "utf8", (err) => {
        if (err && this.pending.has(id)) {
          this.pending.delete(id);
          clearTimeout(timer);
          reject(err);
        }
      });
    });
  }

  dispose(): void {
    for (const [id, req] of this.pending.entries()) {
      clearTimeout(req.timer);
      req.reject(new Error("Windows STA helper disposed"));
      this.pending.delete(id);
    }
    if (this.proc && this.proc.exitCode === null) {
      try {
        this.proc.stdin.end();
        this.proc.kill();
      } catch {
        // Ignore cleanup errors
      }
    }
    this.proc = null;
    this.ready = false;
    if (this.scriptPath) {
      try { unlinkSync(this.scriptPath); } catch {}
      this.scriptPath = null;
    }
  }
}

let sharedHelper: WindowsStaHelperSession | null = null;

export function getWindowsStaHelper(): WindowsStaHelperSession {
  if (!sharedHelper) {
    sharedHelper = new WindowsStaHelperSession();
  }
  return sharedHelper;
}

export function disposeWindowsStaHelper(): void {
  sharedHelper?.dispose();
  sharedHelper = null;
}

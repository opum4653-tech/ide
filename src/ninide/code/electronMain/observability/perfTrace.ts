/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";

let sessionId: string | null = null;
let filePath: string | null = null;
let lastMarkMs: number | null = null;

function resolveFilePath(): string | null {
  if (filePath !== null) return filePath;
  try {
    if (typeof app?.isReady !== "function" || !app.isReady()) return null;
    if (typeof app?.getPath !== "function") return null;
    const userData = app.getPath("userData");
    const dir = join(userData, "perf-trace");
    mkdirSync(dir, { recursive: true });
    if (sessionId === null) sessionId = `${Date.now().toString(36)}-${process.hrtime.bigint().toString(36).slice(-6)}`;
    filePath = join(dir, `perf-trace-${sessionId}.jsonl`);
  } catch (error) {
    console.warn("[ninide-perf-trace] failed to resolve path", error);
    return null;
  }
  return filePath;
}

export interface PerfTraceMark {
  ts: number;
  name: string;
  deltaMs?: number;
  [key: string]: unknown;
}

export function perfTraceMark(name: string, payload?: Record<string, unknown>): void {
  try {
    const path = resolveFilePath();
    if (!path) return;
    const now = Date.now();
    const deltaMs = lastMarkMs === null ? undefined : now - lastMarkMs;
    lastMarkMs = now;
    const entry: PerfTraceMark = { ts: now, name, ...(deltaMs !== undefined ? { deltaMs } : {}), ...(payload ?? {}) };
    appendFileSync(path, JSON.stringify(entry) + "\n", "utf8");
  } catch (error) {
    console.warn("[ninide-perf-trace] mark failed", name, error);
  }
}

export function perfTraceResetForTests(): void {
  sessionId = null;
  filePath = null;
  lastMarkMs = null;
}

export function perfTraceFilePath(): string | null {
  return resolveFilePath();
}

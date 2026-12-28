/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { LRUCache } from "lru-cache";
import { createMainLogger, withContext, type MainLogger } from "@app/loggingMain";

let activeHostLogger: MainLogger | null = null;

export function createHostLogger(filePath: string): MainLogger {
  activeHostLogger = createMainLogger({
    filePath,
    serviceName: "app-agent-host",
  });
  return activeHostLogger;
}

function currentHostLogger(): MainLogger {
  activeHostLogger ??= createMainLogger({
    serviceName: "app-agent-host",
  });
  return activeHostLogger;
}

export function hostLog(logger: MainLogger, scope: string): MainLogger {
  return withContext(logger, { scope });
}

const seenTracePhases = new LRUCache<string, true>({ max: 512 });

function hostRole(): "main" | "worker" {
  return process.env.APP_AGENT_WORKER === "1" ? "worker" : "main";
}

function shouldEmitHostTraceLog(phase: string, channel: string, traceId?: string): boolean {
  if (!traceId) return true;
  // When running inside the worker process, Main IPC handlers already emit the authoritative
  // trace receipt/dispatch line for the same traceId to the shared app.1.log file.
  const key = `${phase}:${channel}:${traceId}`;
  if (seenTracePhases.has(key)) return false;
  seenTracePhases.set(key, true);
  return true;
}

export function hostReceived(channel: string, traceId?: string, sessionId?: string): void {
  if (!shouldEmitHostTraceLog("received", channel, traceId)) return;
  hostLog(currentHostLogger(), "ipc-agent").info(
    { phase: "ipc.received", channel, traceId, sessionId, role: hostRole() },
    `${channel} received`,
  );
}

export function hostDispatched(channel: string, traceId?: string, sessionId?: string): void {
  if (!shouldEmitHostTraceLog("dispatched", channel, traceId)) return;
  hostLog(currentHostLogger(), "ipc-agent").info(
    { phase: "ipc.dispatched", channel, traceId, sessionId, role: hostRole() },
    `${channel} dispatched`,
  );
}

export function hostFailed(channel: string, traceId?: string, error?: unknown): void {
  hostLog(currentHostLogger(), "ipc-agent").error(
    {
      phase: "ipc.failed",
      channel,
      traceId,
      error: error instanceof Error ? { name: error.name, message: error.message } : String(error),
    },
    `${channel} failed`,
  );
}

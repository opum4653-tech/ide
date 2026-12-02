/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { webContents, type BrowserWindow, type WebContents } from "electron";
import { createMainLogger } from "@ninide/logging-main";

const moduleLogger = createMainLogger({ name: "pi-bridge-send-safe" });

const SAFE_CHANNEL_PREFIX = "safe::";

const DEFAULT_THROTTLE_MS = 30_000;
const DEFAULT_INTERVAL_MS = 30_000;
const DEFAULT_STARTUP_DELAY_MS = 0;
const BROADCAST_CHANNEL = "electron-bridge-status";
const UNAVAILABLE_CHANNEL = "bridge:unavailable";

let unavailableThrottleState: { lastReason: string; lastAt: number } | null = null;

export interface SendSafeOptions {
  traceId?: string;
}

export interface BridgeStatusPayload {
  available: boolean;
  consecutiveFailures: number;
  lastErrorMessage: string | null;
  lastUpdated: number;

  hostCore?: {
    mode: "ok" | "degraded" | "unavailable";
    crashes: number;
    lastReason?: string;
  };
}

export function sendSafe(
  win: BrowserWindow | null | undefined,
  channel: string,
  payload: unknown,
  opts: SendSafeOptions = {},
): boolean {
  if (!win) {
    moduleLogger.warn({ channel, traceId: opts.traceId, reason: "null-window" }, "sendSafe skipped");
    return false;
  }
  if (win.isDestroyed()) {
    moduleLogger.warn({ channel, traceId: opts.traceId, reason: "window-destroyed" }, "sendSafe skipped");
    return false;
  }
  const contents = win.webContents;
  if (!contents || contents.isDestroyed()) {
    moduleLogger.warn({ channel, traceId: opts.traceId, reason: "webcontents-destroyed" }, "sendSafe skipped");
    return false;
  }
  try {
    contents.send(channel, payload);
    return true;
  } catch (error) {
    moduleLogger.warn({ channel, traceId: opts.traceId, err: String(error) }, "sendSafe threw");
    return false;
  }
}

export function sendSafeFast(contents: WebContents, channel: string, payload: unknown): boolean {
  try {
    contents.send(channel, payload);
    return true;
  } catch {
    return false;
  }
}

export function sendSafeToContents(
  contents: WebContents | null | undefined,
  channel: string,
  payload: unknown,
  opts: SendSafeOptions = {},
): boolean {
  if (!contents) {
    moduleLogger.warn({ channel, traceId: opts.traceId, reason: "null-contents" }, "sendSafe skipped");
    return false;
  }
  if (contents.isDestroyed()) {
    moduleLogger.warn({ channel, traceId: opts.traceId, reason: "contents-destroyed" }, "sendSafe skipped");
    return false;
  }
  try {
    contents.send(channel, payload);
    return true;
  } catch (error) {
    moduleLogger.warn({ channel, traceId: opts.traceId, err: String(error) }, "sendSafe threw");
    return false;
  }
}

export interface SendSafeAllResult {
  sent: number;
  skipped: number;
}

export function sendSafeAll(
  channel: string,
  payload: unknown,
  opts: SendSafeOptions = {},
): SendSafeAllResult {
  const all = webContents.getAllWebContents();
  let sent = 0;
  let skipped = 0;
  for (const contents of all) {
    if (sendSafeToContents(contents, channel, payload, opts)) sent += 1;
    else skipped += 1;
  }
  return { sent, skipped };
}

export function notifyBridgeUnavailable(
  reason: string,
  throttleMs: number = DEFAULT_THROTTLE_MS,
): boolean {
  const now = Date.now();
  if (unavailableThrottleState) {
    if (now - unavailableThrottleState.lastAt < throttleMs) {
      return false;
    }
  }
  unavailableThrottleState = { lastReason: reason, lastAt: now };
  const { sent } = sendSafeAll(UNAVAILABLE_CHANNEL, { reason, at: now });
  return sent > 0;
}

export function resetNotifyBridgeUnavailableForTests(): void {
  unavailableThrottleState = null;
}

export interface StreamingCoalescer<T = unknown> {
  enqueue: (delta: string) => void;
  flush: () => void;
  dispose: () => void;

  setContext: (next: T) => void;
}

export interface StreamingCoalescerOptions<T> {
   
  windowMs?: number;
   
  maxBufferBytes?: number;

  emit: (accumulated: string, sessionContext: T) => void;
   
  sessionContext: T;
}

export function createStreamingCoalescer<T>(
  options: StreamingCoalescerOptions<T>,
): StreamingCoalescer<T> {
  const windowMs = options.windowMs ?? 16;
  const maxBufferBytes = options.maxBufferBytes ?? 64 * 1024;
  const emit = options.emit;
   
  const sessionContextHolder: { value: T } = { value: options.sessionContext };

  let buffer = "";
  let timer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  const flush = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (!buffer) return;
    const out = buffer;
    buffer = "";
    emit(out, sessionContextHolder.value);
  };

  const enqueue = (delta: string) => {
    if (disposed || !delta) return;
    buffer += delta;
    if (buffer.length >= maxBufferBytes) {
      flush();
      return;
    }
    if (!timer) {
      timer = setTimeout(flush, windowMs);
    }
  };

  const dispose = () => {
    disposed = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    buffer = "";
  };

  const setContext = (next: T) => {
    sessionContextHolder.value = next;
  };

  return { enqueue, flush, dispose, setContext };
}

export interface BridgeStatusSnapshotProvider {
  (): BridgeStatusPayload;
}

export interface BridgeStatusBroadcaster {
  start(provider?: BridgeStatusSnapshotProvider): void;
  stop(): void;
  isRunning(): boolean;
}

export function createBridgeStatusBroadcaster(
  options: {
    intervalMs?: number;
    startupDelayMs?: number;
    channel?: string;
  } = {},
): BridgeStatusBroadcaster {
  const intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
  const startupDelayMs = options.startupDelayMs ?? DEFAULT_STARTUP_DELAY_MS;
  const channel = options.channel ?? BROADCAST_CHANNEL;
  let timer: ReturnType<typeof setInterval> | null = null;
  let startupTimer: ReturnType<typeof setTimeout> | null = null;
  let provider: BridgeStatusSnapshotProvider | null = null;
  let running = false;

  function broadcastOnce(): void {
    if (!provider) return;
    const payload = provider();
    sendSafeAll(channel, payload);
  }

  return {
    start(p: BridgeStatusSnapshotProvider = () => ({
      available: true,
      consecutiveFailures: 0,
      lastErrorMessage: null,
      lastUpdated: Date.now(),
    })) {
      if (running) return;
      running = true;
      provider = p;
      startupTimer = setTimeout(() => {
        startupTimer = null;
        broadcastOnce();
        timer = setInterval(broadcastOnce, intervalMs);
      }, startupDelayMs);
    },
    stop() {
      if (startupTimer) {
        clearTimeout(startupTimer);
        startupTimer = null;
      }
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      running = false;
      provider = null;
    },
    isRunning() {
      return running;
    },
  };
}

export const SAFE_BRIDGE_CONSTANTS = {
  DEFAULT_THROTTLE_MS,
  DEFAULT_INTERVAL_MS,
  DEFAULT_STARTUP_DELAY_MS,
  BROADCAST_CHANNEL,
  UNAVAILABLE_CHANNEL,
  SAFE_CHANNEL_PREFIX,
} as const;

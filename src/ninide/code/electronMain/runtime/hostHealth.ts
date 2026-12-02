/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type HostCoreMode = "ok" | "degraded" | "unavailable";

export interface HostCoreHealth {
  mode: HostCoreMode;
   
  crashes: number;
   
  lastReason?: string;
}

const CRASH_WINDOW_MS = 60_000;
const MAX_CRASHES_IN_WINDOW = 3;

let crashTimestamps: number[] = [];
let degraded = false;
let lastReason: string | undefined;
let now: () => number = Date.now;

export function __setHostHealthClock(next: () => number): void {
  now = next;
}

export function resetHostCoreHealth(): void {
  crashTimestamps = [];
  degraded = false;
  lastReason = undefined;
}

export function hostCoreHealth(): HostCoreHealth {
  return {
    mode: degraded ? "degraded" : "ok",
    crashes: crashTimestamps.length,
    ...(lastReason ? { lastReason } : {}),
  };
}

export function recordHostExit(info: { code: number | null; signal: NodeJS.Signals | null; intentional: boolean }): void {
  if (info.intentional) return;

  const at = now();
  crashTimestamps = [...crashTimestamps, at].filter((ts) => at - ts < CRASH_WINDOW_MS);
  lastReason = `exit code=${info.code ?? "null"} signal=${info.signal ?? "null"}`;

  if (crashTimestamps.length > MAX_CRASHES_IN_WINDOW) {
    degraded = true;
    // eslint-disable-next-line no-console
    console.error(
      `[ninide-host] host-core crashed ${crashTimestamps.length}x within ${CRASH_WINDOW_MS / 1000}s — marking degraded`,
    );
  } else {
    // eslint-disable-next-line no-console
    console.warn(`[ninide-host] host-core exited unexpectedly (${lastReason})`);
  }
}

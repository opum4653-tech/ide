/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type CoalescerFlushHandler<T> = (batch: readonly T[]) => void;
export type FrameRequest = (callback: FrameRequestCallback) => number;
export type FrameCancel = (handle: number) => void;

export interface UpdateCoalescerOptions {
   
  maxBuffered?: number;
   
  fallbackWindowMs?: number;
   
  requestFrame?: FrameRequest;
   
  cancelFrame?: FrameCancel;
  hasAnimationFrame?: () => boolean;
  setTimeoutFallback?: (cb: FrameRequestCallback, ms: number) => number;
  clearTimeoutFallback?: (handle: number) => void;
}

export interface UpdateCoalescer<T> {
   
  push(update: T): void;
   
  flush(): void;
   
  readonly queued: number;
   
  dispose(): void;
}

export function createUpdateCoalescer<T>(
  flush: CoalescerFlushHandler<T>,
  options: UpdateCoalescerOptions = {},
): UpdateCoalescer<T> {
  const maxBuffered = Math.max(1, Math.floor(options.maxBuffered ?? 4096));
  const fallbackWindowMs = Math.max(0, options.fallbackWindowMs ?? 16);
  const hasAnimationFrame = options.hasAnimationFrame ?? ((): boolean => typeof requestAnimationFrame === "function");
  const requestFrame: FrameRequest =
    options.requestFrame ??
    ((callback) => {
      if (hasAnimationFrame() && typeof requestAnimationFrame === "function") return requestAnimationFrame(callback);
      const fallback = options.setTimeoutFallback ?? ((cb, ms) => setTimeout(cb, ms));
      return fallback(callback, fallbackWindowMs) as unknown as number;
    });
  const cancelFrame: FrameCancel =
    options.cancelFrame ??
    ((handle) => {
      if (hasAnimationFrame() && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(handle);
        return;
      }
      const clear = options.clearTimeoutFallback ?? ((h: number) => clearTimeout(h));
      clear(handle);
    });

  let buffer: T[] = [];
  let pendingFrame: number | null = null;
  let disposed = false;

  const drain = (): void => {
    pendingFrame = null;
    const batch = buffer;
    buffer = [];
    if (batch.length > 0) flush(batch);
  };

  const schedule = (): void => {
    if (pendingFrame !== null || disposed) return;
    pendingFrame = requestFrame(() => drain());
  };

  return {
    push(update: T): void {
      if (disposed) return;
      if (buffer.length >= maxBuffered) {

        if (pendingFrame !== null) {
          cancelFrame(pendingFrame);
          pendingFrame = null;
        }
        drain();
      }
      buffer.push(update);
      schedule();
    },
    flush(): void {
      if (disposed) return;
      if (pendingFrame !== null) {
        cancelFrame(pendingFrame);
        pendingFrame = null;
      }
      drain();
    },
    get queued(): number {
      return buffer.length;
    },
    dispose(): void {
      disposed = true;
      if (pendingFrame !== null) {
        cancelFrame(pendingFrame);
        pendingFrame = null;
      }
      buffer = [];
    },
  };
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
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
  _options: UpdateCoalescerOptions = {},
): UpdateCoalescer<T> {
  let disposed = false;

  return {
    push(update: T): void {
      if (disposed) return;
      flush([update]);
    },
    flush(): void {
      // Immediate dispatch: React 18 automatic batching + single upstream transport handle framing.
    },
    get queued(): number {
      return 0;
    },
    dispose(): void {
      disposed = true;
    },
  };
}

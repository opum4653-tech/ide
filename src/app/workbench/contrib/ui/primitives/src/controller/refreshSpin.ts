/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState } from "react";

export const DEFAULT_REFRESH_SPIN_MS = 800;

export interface UseRefreshSpinOptions {
  loading?: boolean;
  minSpinMs?: number;
}

export interface RefreshSpinState {
  spinning: boolean;
  trigger: (action?: () => void | Promise<unknown>) => void;
}

function scheduleNextFrame(callback: () => void): () => void {
  if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
    const id = window.requestAnimationFrame(() => callback());
    return () => window.cancelAnimationFrame(id);
  }
  const timer = setTimeout(callback, 0);
  return () => clearTimeout(timer);
}

/**
 * Coordinates click-triggered refresh rotation so the icon starts spinning on
 * the painted frame immediately before running the refresh action, completes at
 * least one full rotation (`minSpinMs`), and stays spinning until any returned
 * promise settles.
 */
export function useRefreshSpin({
  loading = false,
  minSpinMs = DEFAULT_REFRESH_SPIN_MS,
}: UseRefreshSpinOptions = {}): RefreshSpinState {
  const [localSpinning, setLocalSpinning] = useState(false);
  const mountedRef = useRef(true);
  const busyRef = useRef(false);
  const cancelFrameRef = useRef<(() => void) | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelFrameRef.current?.();
      cancelFrameRef.current = null;
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      busyRef.current = false;
    };
  }, []);

  const trigger = useCallback(
    (action?: () => void | Promise<unknown>) => {
      if (busyRef.current || loading) return;
      busyRef.current = true;
      setLocalSpinning(true);

      const minDelay = new Promise<void>((resolve) => {
        timerRef.current = setTimeout(() => {
          timerRef.current = null;
          resolve();
        }, Math.max(0, minSpinMs));
      });

      const runAction = new Promise<void>((resolve) => {
        cancelFrameRef.current = scheduleNextFrame(() => {
          cancelFrameRef.current = null;
          if (!mountedRef.current) {
            resolve();
            return;
          }
          if (!action) {
            resolve();
            return;
          }
          try {
            Promise.resolve(action()).then(
              () => resolve(),
              () => resolve(),
            );
          } catch {
            resolve();
          }
        });
      });

      void Promise.all([runAction, minDelay]).finally(() => {
        busyRef.current = false;
        if (mountedRef.current) {
          setLocalSpinning(false);
        }
      });
    },
    [loading, minSpinMs],
  );

  return {
    spinning: loading || localSpinning,
    trigger,
  };
}
